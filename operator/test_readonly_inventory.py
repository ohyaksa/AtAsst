import unittest
from unittest.mock import patch
from urllib.parse import urlsplit, parse_qs
import json
import readonly_inventory as m
T="2026-12-09T00:00:00.000000Z"
def row(path,missing=False):
    return {"name":m.PREFIX+"/"+path,**({} if missing else {"createTime":T,"updateTime":T})}
class InventoryTest(unittest.TestCase):
    def fixture(self,action,parent,collection,read_time,token):
        self.assertEqual(read_time,T)
        if action=="collections":
            roots={():["people"],("people","p"):["newSub"],("people","missing"):["futureSub"]}
            if parent==(): return {"collectionIds":["people"],"nextPageToken":"next"} if not token else {"collectionIds":["futureRoot"]}
            return {"collectionIds":roots.get(parent,[])}
        return {"documents":{((),"people"):[row("people/p"),row("people/missing",True)],
            ((),"futureRoot"):[row("futureRoot/u")],
            (("people","p"),"newSub"):[row("people/p/newSub/q")],
            (("people","missing"),"futureSub"):[row("people/missing/futureSub/x")]
            }.get((parent,collection),[])}
    def test_complete_unknown_and_missing(self):
        a=m.inventory(self.fixture,T,budget=100)
        self.assertEqual((a["documents"],a["missing_parents"],a["root_collections"]), (4,1,2))
        self.assertEqual(a["known_root_counts"],{"people":3})
        self.assertEqual(a["unknown_root_documents"],1)
        self.assertFalse(a["backup_created"]);self.assertEqual(a["write_count"],0)
        self.assertNotIn("futureRoot",json.dumps(a))
    def test_budget_fail_closed(self):
        with self.assertRaisesRegex(m.Blocked,"BUDGET"): m.inventory(self.fixture,T,budget=2)
    def test_wrong_project_rejected(self):
        def request(a,p,c,t,k):
            return {"collectionIds":["people"]} if a=="collections" else {"documents":[{"name":"projects/other/databases/(default)/documents/people/p"}]}
        with self.assertRaisesRegex(m.Blocked,"WRONG_PROJECT"): m.inventory(request,T,budget=100)
    def test_pagination_loop(self):
        def request(*args): return {"collectionIds":[],"nextPageToken":"same"}
        with self.assertRaisesRegex(m.Blocked,"REPEATED_PAGE_TOKEN"): m.inventory(request,T,budget=100)
    def test_transport_fixed_read_only_urls(self):
        class Response:
            def __enter__(self): return self
            def __exit__(self,*a): return False
            def read(self,*a): return b"{}"
        class Opener:
            def open(self,req,timeout):
                requests.append(req);return Response()
        requests=[]
        with patch.object(m,"build_opener",return_value=Opener()):
            read=m.rest_reader("synthetic-token")
            read("collections",("people","p"),None,T,None)
            read("documents",("people","p"),"sub",T,"page")
            with self.assertRaisesRegex(m.Blocked,"READ_ONLY"):read("delete",(),None,T,None)
        self.assertEqual(requests[0].get_method(),"POST")
        self.assertTrue(requests[0].full_url.endswith("/people/p:listCollectionIds"))
        self.assertEqual(json.loads(requests[0].data)["readTime"],T)
        q=parse_qs(urlsplit(requests[1].full_url).query)
        self.assertEqual(q["readTime"],[T]);self.assertEqual(q["showMissing"],["true"])
        self.assertEqual(requests[1].get_method(),"GET")
        self.assertEqual(q["mask.fieldPaths"],["atasst_inventory_probe_not_data"])
    def test_default_cli_never_gets_token(self):
        with patch("sys.argv",["readonly_inventory.py"]),patch.object(m.subprocess,"run") as run:
            with self.assertRaisesRegex(m.Blocked,"EXPLICIT_APPROVAL"):m.main()
            run.assert_not_called()
if __name__=="__main__": unittest.main()
