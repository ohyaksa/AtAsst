#!/usr/bin/env python3
"""AtAsst production preflight. Read-only; no dependencies, writes, credentials file,
or personal details in output. Run in authorized Cloud Shell. Never paste access token."""
import datetime as dt
import hashlib
import json
import os
import re
import subprocess
import sys
from urllib.parse import urlencode, quote
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.error import HTTPError

PROJECT = "atasst-auth-test-2026"
DOCS = "https://firestore.googleapis.com/v1/projects/" + PROJECT + "/databases/(default)/documents"
RULES = "https://firebaserules.googleapis.com/v1/projects/" + PROJECT
BASELINE = "rules_version\x1f=\x1f'2'\x1f;\x1fservice\x1fcloud\x1f.\x1ffirestore\x1f{\x1fmatch\x1f/\x1fdatabases\x1f/\x1f{\x1fdatabase\x1f}\x1f/\x1fdocuments\x1f{\x1ffunction\x1fpersonPath\x1f(\x1fid\x1f)\x1f{\x1freturn\x1f/\x1fdatabases\x1f/\x1f$\x1f(\x1fdatabase\x1f)\x1f/\x1fdocuments\x1f/\x1fpeople\x1f/\x1f$\x1f(\x1fid\x1f)\x1f;\x1f}\x1ffunction\x1fvalidPerson\x1f(\x1fid\x1f,\x1fuid\x1f)\x1f{\x1freturn\x1fid\x1fis\x1fstring\x1f&\x1f&\x1fid\x1f.\x1fsize\x1f(\x1f)\x1f>\x1f0\x1f&\x1f&\x1fid\x1f.\x1fmatches\x1f(\x1f'^[^/]+$'\x1f)\x1f&\x1f&\x1fexists\x1f(\x1fpersonPath\x1f(\x1fid\x1f)\x1f)\x1f&\x1f&\x1fget\x1f(\x1fpersonPath\x1f(\x1fid\x1f)\x1f)\x1f.\x1fdata\x1f.\x1fuser_account_uid\x1f=\x1f=\x1fuid\x1f&\x1f&\x1fget\x1f(\x1fpersonPath\x1f(\x1fid\x1f)\x1f)\x1f.\x1fdata\x1f.\x1fis_active\x1f=\x1f=\x1ftrue\x1f;\x1f}\x1ffunction\x1feligibleMaster\x1f(\x1fuid\x1f,\x1faccount\x1f)\x1f{\x1freturn\x1frequest\x1f.\x1fauth\x1f!\x1f=\x1fnull\x1f&\x1f&\x1frequest\x1f.\x1fauth\x1f.\x1fuid\x1f=\x1f=\x1fuid\x1f&\x1f&\x1frequest\x1f.\x1fauth\x1f.\x1ftoken\x1f.\x1ffirebase\x1f.\x1fsign_in_provider\x1f=\x1f=\x1f'google.com'\x1f&\x1f&\x1faccount\x1f.\x1frole\x1f=\x1f=\x1f'MASTER_ADMIN'\x1f&\x1f&\x1faccount\x1f.\x1faccount_status\x1f=\x1f=\x1f'ACTIVE'\x1f&\x1f&\x1fvalidPerson\x1f(\x1faccount\x1f.\x1fperson_id\x1f,\x1fuid\x1f)\x1f;\x1f}\x1ffunction\x1fmaster\x1f(\x1f)\x1f{\x1freturn\x1frequest\x1f.\x1fauth\x1f!\x1f=\x1fnull\x1f&\x1f&\x1feligibleMaster\x1f(\x1frequest\x1f.\x1fauth\x1f.\x1fuid\x1f,\x1fget\x1f(\x1f/\x1fdatabases\x1f/\x1f$\x1f(\x1fdatabase\x1f)\x1f/\x1fdocuments\x1f/\x1fuserAccounts\x1f/\x1f$\x1f(\x1frequest\x1f.\x1fauth\x1f.\x1fuid\x1f)\x1f)\x1f.\x1fdata\x1f)\x1f;\x1f}\x1fmatch\x1f/\x1fuserAccounts\x1f/\x1f{\x1fuid\x1f}\x1f{\x1fallow\x1fget\x1f:\x1fif\x1feligibleMaster\x1f(\x1fuid\x1f,\x1fresource\x1f.\x1fdata\x1f)\x1f;\x1fallow\x1flist\x1f,\x1fcreate\x1f,\x1fupdate\x1f,\x1fdelete\x1f:\x1fif\x1ffalse\x1f;\x1f}\x1fmatch\x1f/\x1fmigrationSources\x1f/\x1fseatattend\x1f-\x1fv0292\x1f-\x1f103\x1f{\x1fallow\x1fget\x1f:\x1fif\x1fmaster\x1f(\x1f)\x1f;\x1fallow\x1flist\x1f,\x1fcreate\x1f,\x1fupdate\x1f,\x1fdelete\x1f:\x1fif\x1ffalse\x1f;\x1f}\x1ffunction\x1fsha\x1f(\x1fv\x1f)\x1f{\x1freturn\x1fv\x1fis\x1fstring\x1f&\x1f&\x1fv\x1f.\x1fmatches\x1f(\x1f'^[0-9a-f]{64}$'\x1f)\x1f;\x1f}\x1ffunction\x1fstatePath\x1f(\x1f)\x1f{\x1freturn\x1f/\x1fdatabases\x1f/\x1f$\x1f(\x1fdatabase\x1f)\x1f/\x1fdocuments\x1f/\x1fsourceImportState\x1f/\x1fcurrent\x1f;\x1f}\x1ffunction\x1fbatchPath\x1f(\x1fv\x1f)\x1f{\x1freturn\x1f/\x1fdatabases\x1f/\x1f$\x1f(\x1fdatabase\x1f)\x1f/\x1fdocuments\x1f/\x1fsourceImportBatches\x1f/\x1f$\x1f(\x1fv\x1f)\x1f;\x1f}\x1ffunction\x1fpointer\x1f(\x1fp\x1f)\x1f{\x1freturn\x1fp\x1f.\x1fkeys\x1f(\x1f)\x1f.\x1fhasAll\x1f(\x1f[\x1f'sha256'\x1f,\x1f'revision'\x1f,\x1f'updated_by'\x1f,\x1f'updated_at'\x1f]\x1f)\x1f&\x1f&\x1fp\x1f.\x1fkeys\x1f(\x1f)\x1f.\x1fhasOnly\x1f(\x1f[\x1f'sha256'\x1f,\x1f'revision'\x1f,\x1f'updated_by'\x1f,\x1f'updated_at'\x1f]\x1f)\x1f&\x1f&\x1fsha\x1f(\x1fp\x1f.\x1fsha256\x1f)\x1f&\x1f&\x1fp\x1f.\x1frevision\x1fis\x1fint\x1f&\x1f&\x1fp\x1f.\x1frevision\x1f>\x1f=\x1f1\x1f&\x1f&\x1fp\x1f.\x1fupdated_by\x1f=\x1f=\x1frequest\x1f.\x1fauth\x1f.\x1fuid\x1f&\x1f&\x1fp\x1f.\x1fupdated_at\x1f=\x1f=\x1frequest\x1f.\x1ftime\x1f;\x1f}\x1ffunction\x1fnextPointer\x1f(\x1fp\x1f)\x1f{\x1freturn\x1fpointer\x1f(\x1fp\x1f)\x1f&\x1f&\x1f!\x1fexists\x1f(\x1fbatchPath\x1f(\x1fp\x1f.\x1fsha256\x1f)\x1f)\x1f&\x1f&\x1fexistsAfter\x1f(\x1fbatchPath\x1f(\x1fp\x1f.\x1fsha256\x1f)\x1f)\x1f&\x1f&\x1fgetAfter\x1f(\x1fbatchPath\x1f(\x1fp\x1f.\x1fsha256\x1f)\x1f)\x1f.\x1fdata\x1f.\x1fsha256\x1f=\x1f=\x1fp\x1f.\x1fsha256\x1f&\x1f&\x1fgetAfter\x1f(\x1fbatchPath\x1f(\x1fp\x1f.\x1fsha256\x1f)\x1f)\x1f.\x1fdata\x1f.\x1fcreated_by\x1f=\x1f=\x1frequest\x1f.\x1fauth\x1f.\x1fuid\x1f&\x1f&\x1fgetAfter\x1f(\x1fbatchPath\x1f(\x1fp\x1f.\x1fsha256\x1f)\x1f)\x1f.\x1fdata\x1f.\x1fcreated_at\x1f=\x1f=\x1frequest\x1f.\x1ftime\x1f;\x1f}\x1fmatch\x1f/\x1fsourceImportState\x1f/\x1fcurrent\x1f{\x1fallow\x1fget\x1f:\x1fif\x1fmaster\x1f(\x1f)\x1f;\x1fallow\x1fcreate\x1f:\x1fif\x1fmaster\x1f(\x1f)\x1f&\x1f&\x1fnextPointer\x1f(\x1frequest\x1f.\x1fresource\x1f.\x1fdata\x1f)\x1f&\x1f&\x1frequest\x1f.\x1fresource\x1f.\x1fdata\x1f.\x1frevision\x1f=\x1f=\x1f1\x1f;\x1fallow\x1fupdate\x1f:\x1fif\x1fmaster\x1f(\x1f)\x1f&\x1f&\x1fnextPointer\x1f(\x1frequest\x1f.\x1fresource\x1f.\x1fdata\x1f)\x1f&\x1f&\x1fresource\x1f.\x1fdata\x1f.\x1frevision\x1fis\x1fint\x1f&\x1f&\x1frequest\x1f.\x1fresource\x1f.\x1fdata\x1f.\x1frevision\x1f=\x1f=\x1fresource\x1f.\x1fdata\x1f.\x1frevision\x1f+\x1f1\x1f;\x1fallow\x1flist\x1f,\x1fdelete\x1f:\x1fif\x1ffalse\x1f;\x1f}\x1fmatch\x1f/\x1fsourceImportBatches\x1f/\x1f{\x1fdigest\x1f}\x1f{\x1fallow\x1fget\x1f:\x1fif\x1fmaster\x1f(\x1f)\x1f&\x1f&\x1fsha\x1f(\x1fdigest\x1f)\x1f;\x1fallow\x1fcreate\x1f:\x1fif\x1fmaster\x1f(\x1f)\x1f&\x1f&\x1fsha\x1f(\x1fdigest\x1f)\x1f&\x1f&\x1frequest\x1f.\x1fresource\x1f.\x1fdata\x1f.\x1fkeys\x1f(\x1f)\x1f.\x1fhasAll\x1f(\x1f[\x1f'schema'\x1f,\x1f'sha256'\x1f,\x1f'payload_json'\x1f,\x1f'created_by'\x1f,\x1f'created_at'\x1f]\x1f)\x1f&\x1f&\x1frequest\x1f.\x1fresource\x1f.\x1fdata\x1f.\x1fkeys\x1f(\x1f)\x1f.\x1fhasOnly\x1f(\x1f[\x1f'schema'\x1f,\x1f'sha256'\x1f,\x1f'payload_json'\x1f,\x1f'created_by'\x1f,\x1f'created_at'\x1f]\x1f)\x1f&\x1f&\x1frequest\x1f.\x1fresource\x1f.\x1fdata\x1f.\x1fschema\x1f=\x1f=\x1f'atasst-private-source-v1'\x1f&\x1f&\x1frequest\x1f.\x1fresource\x1f.\x1fdata\x1f.\x1fsha256\x1f=\x1f=\x1fdigest\x1f&\x1f&\x1frequest\x1f.\x1fresource\x1f.\x1fdata\x1f.\x1fpayload_json\x1fis\x1fstring\x1f&\x1f&\x1frequest\x1f.\x1fresource\x1f.\x1fdata\x1f.\x1fpayload_json\x1f.\x1fsize\x1f(\x1f)\x1f>\x1f0\x1f&\x1f&\x1frequest\x1f.\x1fresource\x1f.\x1fdata\x1f.\x1fpayload_json\x1f.\x1fsize\x1f(\x1f)\x1f<\x1f=\x1f262143\x1f&\x1f&\x1frequest\x1f.\x1fresource\x1f.\x1fdata\x1f.\x1fcreated_by\x1f=\x1f=\x1frequest\x1f.\x1fauth\x1f.\x1fuid\x1f&\x1f&\x1frequest\x1f.\x1fresource\x1f.\x1fdata\x1f.\x1fcreated_at\x1f=\x1f=\x1frequest\x1f.\x1ftime\x1f&\x1f&\x1fexistsAfter\x1f(\x1fstatePath\x1f(\x1f)\x1f)\x1f&\x1f&\x1fgetAfter\x1f(\x1fstatePath\x1f(\x1f)\x1f)\x1f.\x1fdata\x1f.\x1fsha256\x1f=\x1f=\x1fdigest\x1f&\x1f&\x1fgetAfter\x1f(\x1fstatePath\x1f(\x1f)\x1f)\x1f.\x1fdata\x1f.\x1fupdated_by\x1f=\x1f=\x1frequest\x1f.\x1fauth\x1f.\x1fuid\x1f&\x1f&\x1fgetAfter\x1f(\x1fstatePath\x1f(\x1f)\x1f)\x1f.\x1fdata\x1f.\x1fupdated_at\x1f=\x1f=\x1frequest\x1f.\x1ftime\x1f;\x1fallow\x1flist\x1f,\x1fupdate\x1f,\x1fdelete\x1f:\x1fif\x1ffalse\x1f;\x1f}\x1fmatch\x1f/\x1f{\x1fdocument\x1f=\x1f*\x1f*\x1f}\x1f{\x1fallow\x1fread\x1f,\x1fwrite\x1f:\x1fif\x1ffalse\x1f;\x1f}\x1f}\x1f}"
EXPECTED = {"people", "userAccounts", "sourceImportState", "sourceImportBatches"}
class Stop(Exception):
    pass
def require(ok, code):
    if not ok:
        raise Stop(code)
def rule_tokens(s):
    return "\x1f".join(x for x in re.findall(r"""'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|//[^\n]*|[A-Za-z0-9_]+|[^\s]""",s) if not x.startswith("//"))
def isid(s):
    return isinstance(s,str) and re.fullmatch(r"[A-Za-z0-9_-]{1,120}",s) is not None
def val(doc, field, kind):
    return doc.get("fields", {}).get(field, {}).get(kind)
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None
def api(token):
    opener = build_opener(NoRedirect())
    def request(url, label, body=None):
        require(url.startswith(DOCS + "/") or url == DOCS + ":listCollectionIds" or url.startswith(RULES + "/"), "UNEXPECTED_ENDPOINT")
        # The sole POST operation is listCollectionIds, which is read-only.
        require(body is None or url == DOCS + ":listCollectionIds", "WRITE_BLOCKED")
        try:
            req=Request(url,headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"},data=None if body is None else json.dumps(body).encode(),method="GET" if body is None else "POST")
            with opener.open(req,timeout=30) as resp:
                return json.load(resp)
        except HTTPError as e:
            raise Stop(label+"_HTTP_"+str(e.code)) from None
        except Exception:
            raise Stop(label+"_READ_FAILED") from None
    return request
def collection_ids(read):
    out=set()
    page=None
    for _ in range(10):
        result=read(DOCS+":listCollectionIds","COLLECTIONS",{"pageSize":100,**({"pageToken":page} if page else {})})
        out.update(result.get("collectionIds",[]))
        page=result.get("nextPageToken")
        if not page:
            return out
    raise Stop("COLLECTION_SCAN_LIMIT")
def list_docs(read,collection,fields):
    out=[]
    page=None
    for _ in range(10):
        params=[("pageSize",100),*[("mask.fieldPaths",x) for x in fields]]
        if page:
            params.append(("pageToken",page))
        result=read(DOCS+"/"+collection+"?"+urlencode(params),collection.upper())
        out.extend(result.get("documents",[]))
        page=result.get("nextPageToken")
        if not page:
            return out
    raise Stop("IDENTITY_SCAN_LIMIT")
def inspect(read, now=None):
    release=read(RULES+"/releases/cloud.firestore","RULE_RELEASE")
    ref=release.get("rulesetName","")
    require(re.fullmatch(r"projects/"+PROJECT+r"/rulesets/[^/]+",ref),"RULESET_PROJECT_MISMATCH")
    rule=read("https://firebaserules.googleapis.com/v1/"+ref,"RULESET")
    files=rule.get("source",{}).get("files",[])
    require(len(files)==1 and rule_tokens(files[0].get("content",""))==BASELINE,"PUBLISHED_RULES_CHANGED")
    roots=collection_ids(read)
    require(EXPECTED.issubset(roots),"EXPECTED_COLLECTION_MISSING")
    require(not (roots-EXPECTED-{"migrationSources"}),"UNEXPECTED_COLLECTION_REVIEW_REQUIRED")
    pointer=read(DOCS+"/sourceImportState/current","SOURCE_POINTER")
    digest=val(pointer,"sha256","stringValue")
    rev=val(pointer,"revision","integerValue")
    require(isinstance(digest,str) and re.fullmatch(r"[a-f0-9]{64}",digest) and str(rev).isdigit() and int(rev)>=1,"INVALID_POINTER")
    batch=read(DOCS+"/sourceImportBatches/"+digest,"SOURCE_BATCH")
    payload=val(batch,"payload_json","stringValue")
    schema="atasst-private-source-v1"
    require(val(batch,"schema","stringValue")==schema and val(batch,"sha256","stringValue")==digest and isinstance(payload,str) and hashlib.sha256(payload.encode()).hexdigest()==digest,"SOURCE_HASH_MISMATCH")
    source=json.loads(payload)
    require(source.get("schema")==schema,"SOURCE_SCHEMA_MISMATCH")
    people=source.get("people")
    seats=source.get("seats")
    meetings=source.get("meeting_dates")
    require(isinstance(people,list) and 0<len(people)<=150 and isinstance(seats,list) and len(seats)<=300 and isinstance(meetings,list),"SOURCE_MANIFEST_LIMIT")
    ids=[x.get("person_id") for x in people]
    sids=[x.get("seat_id") for x in seats]
    require(all(map(isid,ids+sids)) and len(set(ids))==len(ids) and len(set(sids))==len(sids) and not(set(sids)&{"IN_PERSON","ZOOM","ABSENT","UNSELECTED"}),"SOURCE_IDS_INVALID")
    dates=[x.get("date") for x in meetings]
    require(all(isinstance(x,str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}",x) and dt.date.fromisoformat(x).isoformat()==x for x in dates) and len(set(dates))==len(dates),"SCHEDULE_INVALID")
    today=(now or dt.datetime.now(dt.timezone(dt.timedelta(hours=9)))).date().isoformat()
    scheduled=[x for x in meetings if x["date"]==today]
    require(all(isinstance(x.get("meeting_type"),str) and x["meeting_type"].strip() for x in meetings),"SCHEDULE_TYPE_INVALID")
    canonical=list_docs(read,"people",["is_active","user_account_uid"])
    accounts=list_docs(read,"userAccounts",["role","account_status","person_id"])
    byid=lambda rows:{x["name"].rsplit("/",1)[-1]:x for x in rows}
    persons=byid(canonical)
    masters=0
    broken=0
    for uid,acct in byid(accounts).items():
        pid=val(acct,"person_id","stringValue")
        person=persons.get(pid,{})
        linked=val(person,"user_account_uid","stringValue")==uid
        if not linked:
            broken+=1
        if linked and val(person,"is_active","booleanValue") is True and val(acct,"role","stringValue")=="MASTER_ADMIN" and val(acct,"account_status","stringValue")=="ACTIVE":
            masters+=1
    require(masters>=1 and broken==0,"ACCOUNT_LINK_REVIEW_REQUIRED")
    # Re-read controls to detect concurrent change; not a single atomic snapshot.
    pointer2=read(DOCS+"/sourceImportState/current","SOURCE_RECHECK")
    release2=read(RULES+"/releases/cloud.firestore","RULE_RECHECK")
    require(val(pointer2,"sha256","stringValue")==digest and val(pointer2,"revision","integerValue")==rev and release2.get("rulesetName")==ref and collection_ids(read)==roots,"PREFLIGHT_CHANGED_RETRY")
    return {"status":"READ_ONLY_PASS","project":PROJECT,"published_baseline":"MATCH","source_revision":int(rev),"source_hash_verified":True,"source_people":len(ids),"source_seats":len(sids),"scheduled_dates":len(dates),"today_kst":today,"today_schedule_count":len(scheduled),"canonical_people_docs":len(persons),"roster_id_overlap_count":len(set(ids)&set(persons)),"account_docs":len(accounts),"linked_active_master_count":masters,"broken_account_links":broken,"attendance_collections_absent":True,"writes":0}
def main():
    try:
        require(not os.environ.get("FIRESTORE_EMULATOR_HOST") and not os.environ.get("FIREBASE_AUTH_EMULATOR_HOST"),"UNEXPECTED_EMULATOR")
        token=subprocess.run(["gcloud","auth","print-access-token","--quiet"],check=True,capture_output=True,text=True,timeout=45).stdout.strip()
        require(bool(token),"GCLOUD_AUTH_REQUIRED")
        print(json.dumps(inspect(api(token)),ensure_ascii=False,indent=2))
    except Stop as exc:
        print(json.dumps({"status":"BLOCKED","reason":str(exc),"writes":0}))
        return 1
    except subprocess.SubprocessError:
        print('{"status":"BLOCKED","reason":"GCLOUD_AUTH_REQUIRED","writes":0}')
        return 1
    except Exception:
        print('{"status":"BLOCKED","reason":"PREFLIGHT_INPUT_OR_ENVIRONMENT_ERROR","writes":0}')
        return 1
    return 0
if __name__=="__main__":
    sys.exit(main())
