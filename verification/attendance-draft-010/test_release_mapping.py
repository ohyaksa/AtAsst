import datetime as dt
import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'server'))
from release_mapping_audit import membership_counts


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

if __name__=='__main__':
    unittest.main()
