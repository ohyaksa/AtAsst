import datetime as dt
import copy
import hashlib
import json
import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'server'))
from release_mapping_audit import membership_counts, audit, audit_target, load_batch, recheck_target
from firebase_readonly_preflight import DOCS, RULES, Stop


class MappingTests(unittest.TestCase):
    def test_endpoint_and_overlap(self):
        def row(key, start, end):
            return {'name':'members/'+key,'fields':{
                'membership_id':{'stringValue':key},'person_id':{'stringValue':'p'},'group_id':{'stringValue':'g'},
                'valid_from':{'timestampValue':start},'valid_to':end}}
        old=row('old','2026-11-30T15:00:00Z',{'stringValue':'2026-12-07'})
        fresh=row('new','2026-12-06T15:00:00Z',{'nullValue':None})
        check=lambda rows:membership_counts(['p'],{'g'},rows,dt.date(2026,12,7))
        self.assertEqual(check([old,fresh]),dict(missing=0,overlap=0,invalid_history=0))
        self.assertEqual(check([old])['missing'],1)
        self.assertEqual(check([fresh,fresh])['overlap'],1)
        bad=row('partial','2026-12-06T15:00:00.000000001Z',{'nullValue':None})
        self.assertEqual(check([bad])['invalid_history'],1)


class HistoricalAuditTests(unittest.TestCase):
    day = dt.date(2026,12,7)
    day_path = DOCS + '/attendanceMeetingDays/2026-12-07'
    meeting_path = DOCS + '/attendanceMeetings/m'
    rev_path = meeting_path + '/attendanceRevisions/r1'

    @staticmethod
    def doc(**fields):
        def encode(value):
            if value is None:
                return {'nullValue':None}
            if isinstance(value, list):
                return {'arrayValue':{'values':[encode(v) for v in value]}}
            if isinstance(value, dict):
                return {'mapValue':{'fields':{k:encode(v) for k,v in value.items()}}}
            if isinstance(value, int):
                return {'integerValue':str(value)}
            return {'stringValue':value}
        return {'fields':{k:encode(v) for k,v in fields.items()}}

    def batch(self, people, seats):
        payload=json.dumps({'schema':'atasst-private-source-v1',
                            'people':[{'person_id':p} for p in people],
                            'seats':[{'seat_id':s} for s in seats]})
        digest=hashlib.sha256(payload.encode()).hexdigest()
        self.docs[DOCS+'/sourceImportBatches/'+digest]=self.doc(
            schema='atasst-private-source-v1',sha256=digest,payload_json=payload)
        return digest

    def setUp(self):
        self.docs={}
        self.old=self.batch(['old_person'], ['old_seat'])
        self.new=self.batch(['new_person'], ['new_seat'])
        self.docs[DOCS+'/sourceImportState/current']=self.doc(sha256=self.new)
        self.docs[RULES+'/releases/cloud.firestore']={'rulesetName':'fixture'}
        self.docs[self.day_path]=self.doc(date=self.day.isoformat(),meeting_id='m',
                                         revision_id='r1',meeting_type='WEEKEND',source_sha256=self.old)
        self.docs[self.meeting_path]=self.doc(meeting_id='m',meeting_date=self.day.isoformat(),
                    meeting_type='WEEKEND',active_revision_id='r1',latest_finalized_revision_id='r1')
        self.docs[self.rev_path]=self.doc(meeting_id='m',revision_id='r1',state='CLOSED',
                        source_sha256=self.old,roster_ids=['old_person'],seat_ids=['old_seat'],
                        finalized_summary={'schema_version':2})
        g=self.doc(group_id='g');g['name']='groups/g'
        history=self.doc(person_id='old_person',group_id='g',membership_id='h',
                         valid_from='2026-12-01',valid_to=None);history['name']='members/h'
        self.collections={'groups':[g],'personGroupMemberships':[history],'people':[],'userAccounts':[]}

    def read(self,path,label,body=None):
        self.assertIsNone(body)
        if '?' in path:
            collection=path.split('?')[0].split('/')[-1]
            return {'documents':copy.deepcopy(self.collections[collection])}
        if path not in self.docs:
            raise Stop(label+'_HTTP_404')
        return copy.deepcopy(self.docs[path])

    def test_historical_audit_uses_old_roster_not_current(self):
        scope,counts=audit(self.read,self.day)
        self.assertEqual(scope,'HISTORICAL_CLOSED_ROSTER')
        self.assertEqual(counts,dict(missing=0,overlap=0,invalid_history=0,
                                     broken_forward=0,broken_reverse=0))
        self.assertNotIn('old_person',json.dumps(counts))

    def test_missing_day_is_readiness_only(self):
        del self.docs[self.day_path]
        scope,counts=audit(self.read,self.day)
        self.assertEqual(scope,'CURRENT_ROSTER_ONLY')
        self.assertEqual(counts['missing'],1)

    def test_open_correction_reads_latest_closed(self):
        self.docs[self.day_path]['fields']['revision_id']={'stringValue':'r2'}
        self.docs[self.meeting_path]['fields']['active_revision_id']={'stringValue':'r2'}
        self.docs[self.meeting_path+'/attendanceRevisions/r2']=self.doc(
            meeting_id='m',revision_id='r2',state='OPEN',source_sha256=self.old)
        scope,counts=audit(self.read,self.day)
        self.assertEqual(scope,'HISTORICAL_CLOSED_ROSTER')
        self.assertEqual(counts['missing'],0)

    def test_bad_batch_and_manifest_are_blocked(self):
        original=copy.deepcopy(self.docs[self.rev_path])
        self.docs[self.rev_path]['fields']['roster_ids']={'arrayValue':{'values':[{'stringValue':'new_person'}]}}
        with self.assertRaisesRegex(Stop,'REVISION_MANIFEST_MISMATCH'):
            audit(self.read,self.day)
        self.docs[self.rev_path]=original
        self.docs[DOCS+'/sourceImportBatches/'+self.old]['fields']['payload_json']={'stringValue':'{}'}
        with self.assertRaisesRegex(Stop,'HASH_MISMATCH'):
            audit(self.read,self.day)

    def test_permission_failure_not_treated_as_missing(self):
        def denied(path,label,body=None):
            if path==self.day_path:
                raise Stop(label+'_HTTP_403')
            return self.read(path,label,body)
        with self.assertRaisesRegex(Stop,'DAY_POINTER_HTTP_403'):
            audit(denied,self.day)

    def test_concurrent_day_change_blocks(self):
        manifest=load_batch(self.read,self.new)
        _,_,controls=audit_target(self.read,self.day,self.new,manifest)
        self.docs[self.day_path]['fields']['revision_id']={'stringValue':'r2'}
        with self.assertRaisesRegex(Stop,'TARGET_CHANGED'):
            recheck_target(self.read,controls)

if __name__=='__main__':
    unittest.main()
