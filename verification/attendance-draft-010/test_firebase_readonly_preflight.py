import datetime as dt
import hashlib
import json
import unittest
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/"server"))
import firebase_readonly_preflight as p

def doc(name, **fields):
    return {"name":name,"fields":{k:{("booleanValue" if isinstance(v,bool) else "integerValue" if isinstance(v,int) else "stringValue"):str(v) if isinstance(v,int) and not isinstance(v,bool) else v} for k,v in fields.items()}}
class TestPreflight(unittest.TestCase):
    def make(self, bad_hash=False, extra=False, bad_rule=False):
        raw={"schema":"atasst-private-source-v1","people":[{"person_id":"p1"}],"seats":[{"seat_id":"s1"}],"meeting_dates":[{"date":"2026-12-06","meeting_type":"WEEKEND"}]}
        payload=json.dumps(raw)
        h=hashlib.sha256(payload.encode()).hexdigest()
        baseline=(Path(__file__).parent/"firestore.published-baseline-1207-034.rules").read_text()
        release={"rulesetName":"projects/"+p.PROJECT+"/rulesets/test"}
        def read(url,label,body=None):
            if label in ["RULE_RELEASE","RULE_RECHECK"]:
                return release
            if label=="RULESET":
                return {"source":{"files":[{"content":baseline+(" invalid" if bad_rule else "")}]}}
            if label=="COLLECTIONS":
                return {"collectionIds":list(p.EXPECTED)+(["attendanceMeetings"] if extra else [])}
            if label in ["SOURCE_POINTER","SOURCE_RECHECK"]:
                return doc("current",sha256=h,revision=2)
            if label=="SOURCE_BATCH":
                return doc(h,schema=raw["schema"],sha256=h,payload_json=payload+(" " if bad_hash else ""))
            if label=="PEOPLE":
                return {"documents":[doc("people/p1",is_active=True,user_account_uid="uid")]}
            if label=="USERACCOUNTS":
                return {"documents":[doc("userAccounts/uid",role="MASTER_ADMIN",account_status="ACTIVE",person_id="p1")]}
            raise AssertionError(label)
        return read
    def test_success_counts_only(self):
        result=p.inspect(self.make(),dt.datetime(2026,12,6))
        self.assertEqual(result["writes"],0)
        self.assertEqual(result["source_people"],1)
        self.assertEqual(result["roster_id_overlap_count"],1)
        self.assertEqual(result["today_schedule_count"],1)
        self.assertNotIn("uid",json.dumps(result))
        self.assertNotIn("p1",json.dumps(result))
    def test_fail_closed(self):
        for args,code in [({"bad_hash":True},"SOURCE_HASH_MISMATCH"),({"extra":True},"UNEXPECTED_COLLECTION_REVIEW_REQUIRED"),({"bad_rule":True},"PUBLISHED_RULES_CHANGED")]:
            with self.assertRaisesRegex(p.Stop,code):
                p.inspect(self.make(**args))
    def test_write_endpoint_guard(self):
        with self.assertRaisesRegex(p.Stop,"WRITE_BLOCKED"):
            p.api("fake")(p.DOCS+"/people/p1","TEST",{"field":"value"})
if __name__=="__main__":
    unittest.main()
