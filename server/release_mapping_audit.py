"""Run on the authorized operator workstation. Output contains counts only."""
import argparse
import datetime as dt
import hashlib
import json
import subprocess
from firebase_readonly_preflight import DOCS, RULES, PROJECT, Stop, api, isid, list_docs, require, val

KST = dt.timezone(dt.timedelta(hours=9))


def date_field(field):
    if 'stringValue' in field:
        day = dt.date.fromisoformat(field['stringValue'])
        require(day.isoformat() == field['stringValue'], 'INVALID_DATE')
        return day
    raw = field['timestampValue']
    stamp = dt.datetime.fromisoformat(raw.replace('Z', '+00:00'))
    local = stamp.astimezone(KST)
    fraction = raw.partition('.')[2].split('Z')[0]
    require(stamp.tzinfo is not None and local.time() == dt.time() and
            (not fraction or set(fraction) == {'0'}), 'NON_MIDNIGHT_TIMESTAMP')
    return local.date()


def membership_counts(roster, groups, history, day):
    counts = dict.fromkeys(roster, 0)
    malformed = 0
    for doc in history:
        pid = val(doc, 'person_id', 'stringValue')
        if pid not in counts:
            continue
        fields = doc['fields']
        try:
            start = date_field(fields['valid_from'])
            end = None if 'nullValue' in fields['valid_to'] else date_field(fields['valid_to'])
            require(end is None or start < end, 'INVALID_INTERVAL')
            require(val(doc, 'membership_id', 'stringValue') == doc['name'].split('/')[-1]
                    and val(doc, 'group_id', 'stringValue') in groups, 'INVALID_REFERENCE')
            counts[pid] += int(start <= day and (end is None or day < end))
        except (ValueError, TypeError, KeyError, Stop):
            malformed += 1
    return {'missing': sum(n == 0 for n in counts.values()),
            'overlap': sum(n > 1 for n in counts.values()), 'invalid_history': malformed}


def audit(read, day):
    path = DOCS + '/sourceImportState/current'
    release_path = RULES + '/releases/cloud.firestore'
    release = read(release_path, 'RULE_RELEASE')
    ptr = read(path, 'POINTER')
    digest = val(ptr, 'sha256', 'stringValue')
    import re
    require(isinstance(digest, str) and re.fullmatch('[a-f0-9]{64}', digest), 'INVALID_POINTER')
    batch = read(DOCS + '/sourceImportBatches/' + digest, 'BATCH')
    payload = val(batch, 'payload_json', 'stringValue')
    require(isinstance(payload, str) and hashlib.sha256(payload.encode()).hexdigest() == digest, 'HASH_MISMATCH')
    roster = [p['person_id'] for p in json.loads(payload)['people']]
    require(len(roster) <= 150 and all(map(isid, roster)) and len(set(roster)) == len(roster), 'INVALID_ROSTER')
    groups = {g['name'].split('/')[-1] for g in list_docs(read,'groups',['group_id'])
              if g['name'].split('/')[-1] == val(g,'group_id','stringValue')}
    history = list_docs(read,'personGroupMemberships',['person_id','group_id','membership_id','valid_from','valid_to'])
    result = membership_counts(roster, groups, history, day)
    people = {p['name'].split('/')[-1]: val(p,'user_account_uid','stringValue')
              for p in list_docs(read,'people',['user_account_uid'])}
    accounts = {a['name'].split('/')[-1]: val(a,'person_id','stringValue')
                for a in list_docs(read,'userAccounts',['person_id'])}
    result['broken_forward'] = sum(people.get(pid) != uid for uid,pid in accounts.items())
    result['broken_reverse'] = sum(accounts.get(uid) != pid for pid,uid in people.items() if uid)
    require(read(path,'POINTER_RECHECK') == ptr and read(release_path,'RULE_RECHECK') == release,'CONTROLS_CHANGED')
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('meeting_day', type=dt.date.fromisoformat)
    day = parser.parse_args().meeting_day
    try:
        token = subprocess.check_output(['gcloud','auth','print-access-token','--quiet'],stderr=subprocess.DEVNULL,text=True,timeout=45).strip()
        require(bool(token),'NO_AUTH')
        counts = audit(api(token), day)
        print(json.dumps({'mapping':'REVIEW' if any(counts.values()) else 'MATCH','day':day.isoformat(),**counts}))
        policy = json.loads(subprocess.check_output(['gcloud','projects','get-iam-policy',PROJECT,'--format=json','--quiet'],stderr=subprocess.DEVNULL,timeout=45))
        print(json.dumps({'project_iam_bindings':len(policy['bindings']), 'inherited_and_effective_permissions':'MANUAL_REVIEW'}))
        raise SystemExit(int(any(counts.values())))
    except Exception as err:
        print(json.dumps({'status':'BLOCKED','reason':str(err) if isinstance(err,Stop) else type(err).__name__,'writes':0}))
        raise SystemExit(1)
