"""Two actual concurrent PostgreSQL sessions against the disposable fixture only."""
import os
import select
import subprocess
import sys
import time

db = sys.argv[1]
if db != "dryer_unapprove_test":
    raise SystemExit("Refusing non-fixture database")
base = ["psql", "-X", "-qAt", "-h", "127.0.0.1", "-U", "postgres", "-d", db,
        "-v", "ON_ERROR_STOP=1"]
owner = "11111111-1111-4111-8111-111111111111"
ids = ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
       "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
       "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
       "dddddddd-dddd-4ddd-8ddd-dddddddddddd"]

def run(sql):
    return subprocess.run(base+["-c",sql],check=True,capture_output=True,text=True,timeout=8).stdout.strip()

for i, d in enumerate(ids):
    run(f"insert into public.seaweed_drying_activity_day_decisions(id,assistant_key,activity_date,approved_work_amount_kes,phone_data_allowance_kes,approved_at) values('{d}','ra-{i}','2026-10-01',500,100,'2026-10-02T00:00:00Z')")

prefix = f"set role authenticated; set fixture.uid='{owner}'; "
def withdraw(d):
    return f"select public.unapprove_authenticated_seaweed_drying_activity_day_decision('fixture','{d}','2026-10-02T00:00:00Z')->>'approval_active';"
def payment(d):
    return f"select public.record_authenticated_seaweed_drying_activity_payment('fixture',gen_random_uuid(),array['{d}'::uuid],current_date,null,null)->>'paid';"
def review(d):
    return f"select public.create_authenticated_seaweed_drying_payment_review('fixture',gen_random_uuid(),array['{d}'::uuid])->>'review';"

def race(first_sql, second_sql, expected, denied):
    first = second = None
    try:
        first = subprocess.Popen(base, stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,bufsize=1)
        first.stdin.write("begin; "+prefix+first_sql+"\n")
        first.stdin.flush()
        if not select.select([first.stdout],[],[],5)[0]:
            raise AssertionError("First transaction did not respond")
        result=first.stdout.readline().strip()
        if result != expected:
            raise AssertionError(f"Expected {expected}, received {result}")
        second=subprocess.Popen(base+["-c",prefix+second_sql],env={**os.environ,"PGAPPNAME":"dryer-withdrawal-race-two"},stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
        deadline=time.monotonic()+4
        while time.monotonic()<deadline:
            if run("select exists(select 1 from pg_stat_activity where application_name='dryer-withdrawal-race-two' and wait_event_type='Lock')")=="t":
                break
            if second.poll() is not None: raise AssertionError("Second transaction did not wait")
            time.sleep(.05)
        else: raise AssertionError("No concurrent lock observed")
        first.stdin.write("commit;\n\\q\n")
        first.stdin.flush()
        first.wait(timeout=5)
        if first.returncode: raise AssertionError(first.stderr.read())
        stdout,stderr=second.communicate(timeout=6)
        if second.returncode==0 or denied not in stderr: raise AssertionError(f"Expected denial {denied}: {stdout} {stderr}")
    finally:
        for proc in (first,second):
            if proc and proc.poll() is None:
                proc.kill()
                proc.wait(timeout=5)

race(withdraw(ids[0]),payment(ids[0]),"false","is not approved")
race(payment(ids[1]),withdraw(ids[1]),"true","already been paid")
race(withdraw(ids[2]),review(ids[2]),"false","is not approved")
race(review(ids[3]),withdraw(ids[3]),"true","Cancel the saved payment review")
assert run("select count(*) from private.seaweed_drying_approval_withdrawals")=="2"
assert run("select count(*) from public.seaweed_drying_payment_activity_days")=="1"
assert run("select count(*) from public.seaweed_drying_payment_reviews")=="1"
assert run("select count(*) from public.seaweed_drying_activity_day_decisions where not approval_active")=="2"
print("Both transaction orders verified for payment and saved review; no double outcome.")
