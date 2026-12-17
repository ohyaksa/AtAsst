"""Run on the authorized operator workstation. Output contains counts only."""
import argparse
import datetime as dt
import hashlib
import json
import os
import re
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


def valid_hash(value):
    return isinstance(value, str) and re.fullmatch('[a-f0-9]{64}', value) is not None


def load_batch(read, digest):
    require(valid_hash(digest), 'INVALID_SOURCE_HASH')
    batch = read(DOCS + '/sourceImportBatches/' + digest, 'BATCH')
    payload = val(batch, 'payload_json', 'stringValue')
    require(val(batch, 'schema', 'stringValue') == 'atasst-private-source-v1'
            and val(batch, 'sha256', 'stringValue') == digest
            and isinstance(payload, str) and hashlib.sha256(payload.encode()).hexdigest() == digest,
            'HASH_MISMATCH')
    source = json.loads(payload)
    require(source.get('schema') == 'atasst-private-source-v1', 'INVALID_SOURCE_SCHEMA')
    roster = [p['person_id'] for p in source['people']]
    seats = [s['seat_id'] for s in source['seats']]
    require(len(roster) <= 150 and len(seats) <= 300 and all(map(isid, roster + seats))
            and len(set(roster)) == len(roster) and len(set(seats)) == len(seats), 'INVALID_MANIFEST')
    return roster, seats


def array_ids(doc, field):
    raw = val(doc, field, 'arrayValue')
    require(isinstance(raw, dict), 'MISSING_REVISION_MANIFEST')
    values = [item.get('stringValue') for item in raw.get('values', [])]
    require(all(map(isid, values)) and len(set(values)) == len(values), 'INVALID_REVISION_MANIFEST')
    return set(values)


def audit_target(read, day, current_hash, current_manifest):
    day_path = DOCS + '/attendanceMeetingDays/' + day.isoformat()
    try:
        pointer = read(day_path, 'DAY_POINTER')
    except Stop as err:
        if str(err) != 'DAY_POINTER_HTTP_404':
            raise
        # Before first release there may be no attendance documents. This is
        # current-roster readiness only, never evidence about a past CLOSED.
        return 'CURRENT_ROSTER_ONLY', current_manifest[0], [(day_path, None)]
    mid = val(pointer, 'meeting_id', 'stringValue')
    rid = val(pointer, 'revision_id', 'stringValue')
    kind = val(pointer, 'meeting_type', 'stringValue')
    sha = val(pointer, 'source_sha256', 'stringValue')
    require(isid(mid) and isid(rid) and isinstance(kind, str) and bool(kind.strip())
            and val(pointer, 'date', 'stringValue') == day.isoformat() and valid_hash(sha),
            'INVALID_DAY_POINTER')
    meeting_path = DOCS + '/attendanceMeetings/' + mid
    meeting = read(meeting_path, 'MEETING')
    require(val(meeting, 'meeting_id', 'stringValue') == mid
            and val(meeting, 'meeting_date', 'stringValue') == day.isoformat()
            and val(meeting, 'meeting_type', 'stringValue') == kind
            and val(meeting, 'active_revision_id', 'stringValue') == rid, 'MEETING_POINTER_MISMATCH')
    rev_path = meeting_path + '/attendanceRevisions/' + rid
    active = read(rev_path, 'ACTIVE_REVISION')
    require(val(active, 'meeting_id', 'stringValue') == mid
            and val(active, 'revision_id', 'stringValue') == rid
            and val(active, 'source_sha256', 'stringValue') == sha
            and val(active, 'state', 'stringValue') in ('OPEN', 'FINALIZING', 'CLOSED'),
            'ACTIVE_REVISION_MISMATCH')
    controls = [(day_path, pointer), (meeting_path, meeting), (rev_path, active)]
    latest = val(meeting, 'latest_finalized_revision_id', 'stringValue')
    target = active
    scope = 'OPEN_REVISION_ONLY'
    if latest is not None:
        require(isid(latest), 'INVALID_CLOSED_POINTER')
        if latest != rid:
            require(val(active, 'state', 'stringValue') != 'CLOSED', 'CLOSED_POINTER_MISMATCH')
            closed_path = meeting_path + '/attendanceRevisions/' + latest
            target = read(closed_path, 'CLOSED_REVISION')
            controls.append((closed_path, target))
        require(val(target, 'state', 'stringValue') == 'CLOSED'
                and val(target, 'meeting_id', 'stringValue') == mid
                and val(target, 'revision_id', 'stringValue') == latest, 'CLOSED_POINTER_MISMATCH')
        summary = val(target, 'finalized_summary', 'mapValue')
        require(isinstance(summary, dict) and
                str(summary.get('fields', {}).get('schema_version', {}).get('integerValue')) in ('1', '2'),
                'UNKNOWN_CLOSED_SCHEMA')
        scope = 'HISTORICAL_CLOSED_ROSTER'
    else:
        require(val(active, 'state', 'stringValue') != 'CLOSED', 'MISSING_CLOSED_POINTER')
    target_hash = val(target, 'source_sha256', 'stringValue')
    require(valid_hash(target_hash) and target_hash == sha, 'HISTORICAL_SOURCE_MISMATCH')
    roster, seats = current_manifest if target_hash == current_hash else load_batch(read, target_hash)
    require(array_ids(target, 'roster_ids') == set(roster)
            and array_ids(target, 'seat_ids') == set(seats), 'REVISION_MANIFEST_MISMATCH')
    return scope, roster, controls


def recheck_target(read, controls):
    for path, expected in controls:
        try:
            actual = read(path, 'TARGET_RECHECK')
        except Stop as err:
            if expected is None and str(err) == 'TARGET_RECHECK_HTTP_404':
                continue
            raise
        require(expected is not None and actual == expected, 'TARGET_CHANGED')


def audit(read, day):
    path = DOCS + '/sourceImportState/current'
    release_path = RULES + '/releases/cloud.firestore'
    release = read(release_path, 'RULE_RELEASE')
    ptr = read(path, 'POINTER')
    digest = val(ptr, 'sha256', 'stringValue')
    current_manifest = load_batch(read, digest)
    scope, roster, controls = audit_target(read, day, digest, current_manifest)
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
    recheck_target(read, controls)
    return scope, result


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('meeting_day', type=dt.date.fromisoformat)
    day = parser.parse_args().meeting_day
    try:
        require(not os.environ.get('FIRESTORE_EMULATOR_HOST') and not os.environ.get('FIREBASE_AUTH_EMULATOR_HOST'), 'UNEXPECTED_EMULATOR')
        token = subprocess.check_output(['gcloud','auth','print-access-token','--quiet'],stderr=subprocess.DEVNULL,text=True,timeout=45).strip()
        require(bool(token),'NO_AUTH')
        scope, counts = audit(api(token), day)
        print(json.dumps({'mapping':'REVIEW' if any(counts.values()) else 'MATCH_WITHIN_SCOPE', 'scope':scope, 'day':day.isoformat(), 'historical_snapshot_comparison':'MANUAL_REVIEW', 'writes':0, **counts}))
        policy = json.loads(subprocess.check_output(['gcloud','projects','get-iam-policy',PROJECT,'--format=json','--quiet'],stderr=subprocess.DEVNULL,timeout=45))
        print(json.dumps({'project_iam_bindings':len(policy['bindings']), 'inherited_and_effective_permissions':'MANUAL_REVIEW'}))
        raise SystemExit(int(any(counts.values())))
    except Exception as err:
        print(json.dumps({'status':'BLOCKED','reason':str(err) if isinstance(err,Stop) else type(err).__name__,'writes':0}))
        raise SystemExit(1)
