#!/usr/bin/env python3
"""One-shot read-only Firestore inventory; NO backup payload or write actions.
Do not run against production until the owner separately authorizes the read.
Only counts and snapshot time leave this process. OAuth stays in memory."""
import argparse
import datetime as dt
import json
import re
import subprocess
import sys
import time
from collections import Counter
from urllib.parse import quote, urlencode
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.error import HTTPError

PROJECT = "atasst-auth-test-2026"
PREFIX = f"projects/{PROJECT}/databases/(default)/documents"
BASE = "https://firestore.googleapis.com/v1/" + PREFIX
KNOWN = frozenset(("people","groups","userAccounts","sourceImportState","sourceImportBatches",
    "migrationSources","personGroupMemberships","attendanceMeetings","attendanceMeetingDays",
    "attendanceParticipants","publicTalkState","publicTalkVersionBatches","excelReferenceLab",
    "sparkSourceActivity","sparkManifestVersions","sparkMembershipEpoch"))
MAX_DOCS = 10000
MAX_REFS = 20000
MAX_COST_ESTIMATE = 20000
PAGE = 100

class Blocked(Exception):
    pass
def require(ok, code):
    if not ok:
        raise Blocked(code)
def component(value):
    require(isinstance(value,str) and 0 < len(value.encode("utf-8")) <= 1500 and
            value not in (".","..") and "/" not in value and
            not any(ord(x)<32 or ord(x)==127 for x in value),"INVALID_PATH")
    return value
def url_path(parts):
    return "/".join(quote(component(x),safe="") for x in parts)
def timestamp():
    # One fixed microsecond-precision historical point, before request start.
    # Clock skew or expiration is fail-closed at the API; no retry/new timestamp.
    return (dt.datetime.now(dt.timezone.utc)-dt.timedelta(seconds=60)).isoformat(timespec="microseconds").replace("+00:00","Z")
def valid_time(value):
    require(isinstance(value,str) and re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z",value),"INVALID_READ_TIME")
    try:
        dt.datetime.fromisoformat(value)
    except ValueError:
        raise Blocked("INVALID_READ_TIME") from None
def parse_path(name,parent,collection):
    require(isinstance(name,str) and name.startswith(PREFIX+"/"),"WRONG_PROJECT")
    parts=tuple(name[len(PREFIX)+1:].split("/"))
    require(len(parts)==len(parent)+2 and parts[:-2]==parent and parts[-2]==collection,"WRONG_PARENT")
    for x in parts: component(x)
    return parts

def inventory(request,read_time,*,budget,max_docs=MAX_DOCS,deadline_seconds=1200):
    """request(action,parent,collection,read_time,page_token) returns REST JSON.
    Entire traversal uses one readTime, including missing-parent descendants.
    Cost units here are a conservative local work counter, not billing metering."""
    valid_time(read_time)
    require(type(budget) is int and 1<=budget<=MAX_COST_ESTIMATE and type(max_docs) is int and 1<=max_docs<=MAX_DOCS,"LIMIT")
    start=time.monotonic()
    calls=refs=docs=missing=0
    root_counts=Counter()
    seen=set()
    root_ids=set()
    def charge():
        require(calls+refs<=budget and time.monotonic()-start<=deadline_seconds,"BUDGET_OR_TIME_LIMIT")
    def pages(action,parent,collection=None):
        nonlocal calls
        token=None
        used=set()
        while True:
            calls+=1; charge()
            response=request(action,parent,collection,read_time,token)
            require(isinstance(response,dict),"INVALID_RESPONSE")
            items=response.get("collectionIds" if action=="collections" else "documents",[])
            require(isinstance(items,list) and len(items)<=PAGE,"INVALID_PAGE")
            yield items
            token=response.get("nextPageToken")
            if token is None or token=="": return
            require(isinstance(token,str) and len(token)<=8192 and token not in used,"REPEATED_PAGE_TOKEN")
            used.add(token)
    def walk(parent):
        nonlocal refs,docs,missing
        require(len(parent)<=100,"DEPTH_LIMIT")
        cols=set()
        for items in pages("collections",parent):
            for c in items:
                component(c); require(c not in cols,"DUPLICATE_COLLECTION"); cols.add(c)
        if not parent: root_ids.update(cols)
        for c in sorted(cols):
            for items in pages("documents",parent,c):
                for row in items:
                    require(isinstance(row,dict),"INVALID_DOCUMENT")
                    path=parse_path(row.get("name"),parent,c)
                    require(path not in seen,"DUPLICATE_DOCUMENT")
                    seen.add(path); refs+=1
                    require(refs<=MAX_REFS,"REFERENCE_LIMIT"); charge()
                    # showMissing=true: missing docs have name but no create/update.
                    present="createTime" in row and "updateTime" in row
                    require(present or set(row)=={"name"},"INVALID_MISSING_DOCUMENT")
                    if present:
                        docs+=1;require(docs<=max_docs,"DOCUMENT_LIMIT")
                        root_counts[path[0]]+=1
                    else: missing+=1
                    # Even a missing parent may own child collections.
                    walk(path)
    walk(())
    charge()
    return {"status":"COMPLETE_INVENTORY_ONLY","project":PROJECT,"read_time_utc":read_time,
        "documents":docs,"missing_parents":missing,"root_collections":len(root_ids),
        "known_root_counts":{k:root_counts[k] for k in sorted(root_ids&KNOWN)},
        "unknown_root_count":len(root_ids-KNOWN),
        "unknown_root_documents":sum(root_counts[k] for k in root_ids-KNOWN),
        "request_count":calls,"reference_count":refs,"local_work_counter":calls+refs,
        "write_count":0,"backup_created":False,"billing_verified":False}
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None
def rest_reader(token):
    require(isinstance(token,str) and bool(token) and not any(c.isspace() for c in token),"AUTH_REQUIRED")
    opener=build_opener(NoRedirect())
    def request(action,parent,collection,read_time,page_token):
        require(action in ("collections","documents"),"READ_ONLY")
        valid_time(read_time)
        url=BASE+("/"+url_path(parent) if parent else "")
        require(len(parent)%2==0,"INVALID_PARENT")
        if action=="collections":
            require(collection is None,"INVALID_COLLECTION_REQUEST")
            url+=":listCollectionIds"
            params={"pageSize":PAGE,"readTime":read_time}
            if page_token: params["pageToken"]=page_token
            data=json.dumps(params).encode()
            method="POST" # documented read-only RPC, not a mutation.
        else:
            url+="/"+quote(component(collection),safe="")
            params={"pageSize":PAGE,"readTime":read_time,"showMissing":"true",
                    "mask.fieldPaths":"atasst_inventory_probe_not_data"}
            if page_token: params["pageToken"]=page_token
            url+="?"+urlencode(params)
            data=None;method="GET"
        try:
            req=Request(url,data=data,method=method,headers={"Authorization":"Bearer "+token,
                "Content-Type":"application/json","Accept":"application/json"})
            with opener.open(req,timeout=30) as response:
                raw=response.read(4*1024*1024+1)
            require(len(raw)<=4*1024*1024,"RESPONSE_LIMIT")
            return json.loads(raw)
        except HTTPError as e:
            raise Blocked("READ_HTTP_"+str(e.code)) from None
        except Blocked:
            raise
        except Exception:
            raise Blocked("READ_FAILED") from None
    return request
def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--approved-live-inventory",action="store_true")
    p.add_argument("--spark-confirmed",action="store_true")
    p.add_argument("--remaining-reads",type=int,default=0)
    p.add_argument("--budget",type=int,default=5000)
    args=p.parse_args()
    require(args.approved_live_inventory and args.spark_confirmed,"EXPLICIT_APPROVAL_REQUIRED")
    # Leave substantial headroom; local counter isn't an exact billing quote.
    require(1<=args.budget<=MAX_COST_ESTIMATE and args.remaining_reads>=2*args.budget+5000,
            "FREE_QUOTA_HEADROOM_REQUIRED")
    try:
        token=subprocess.run(["gcloud","auth","print-access-token"],check=True,
            capture_output=True,text=True,timeout=30).stdout.strip()
    except Exception:
        raise Blocked("AUTH_REQUIRED") from None
    result=inventory(rest_reader(token),timestamp(),budget=args.budget)
    print(json.dumps(result,ensure_ascii=False))
if __name__=="__main__":
    try: main()
    except Blocked as e:
        print(json.dumps({"status":"BLOCKED","reason":str(e),"backup_created":False}),file=sys.stderr)
        sys.exit(1)
    except Exception:
        print('{"status":"BLOCKED","reason":"UNCONFIRMED","backup_created":false}',file=sys.stderr)
        sys.exit(1)
