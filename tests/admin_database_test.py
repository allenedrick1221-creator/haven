#!/usr/bin/env python3
"""Exercise HAVEN's real PostgreSQL RLS and role APIs in a disposable local cluster.

Never accepts a database URL or hosted target. Requires PostgreSQL 17+ binaries.
Usage: python3 tests/admin_database_test.py --pg-bin /path/to/postgres/bin
Optional --pg-share supplies initdb's installed shared-data directory.
"""
import argparse
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import time

REPO = Path(__file__).resolve().parents[1]
UID = {name: f"00000000-0000-4000-8000-{number:012d}" for number, name in enumerate(
    ["customer1", "customer2", "agent", "admin1", "admin2", "unconfirmed"], 1)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pg-bin", default=os.getenv("HAVEN_TEST_PG_BIN"))
    parser.add_argument("--pg-share", default=os.getenv("HAVEN_TEST_PG_SHARE"))
    parser.add_argument("--report")
    args = parser.parse_args()
    found = args.pg_bin or (str(Path(shutil.which("initdb")).parent) if shutil.which("initdb") else None)
    if not found:
        parser.error("Provide local PostgreSQL binaries using --pg-bin; hosted databases are never used.")
    binaries = Path(found).resolve()
    for binary in ("initdb", "pg_ctl", "psql"):
        if not (binaries / binary).is_file():
            parser.error(f"Missing PostgreSQL binary: {binaries / binary}")
    env = {key: value for key, value in os.environ.items() if not key.startswith("PG")}
    env.update(PGCONNECT_TIMEOUT="5", PGAPPNAME="haven-admin-tests")
    checks = []

    def ok(label, condition=True):
        if not condition:
            raise AssertionError(label)
        checks.append(label)
        print("PASS", label, flush=True)

    with tempfile.TemporaryDirectory(prefix="haven-admin-db-") as temp:
        work = Path(temp)
        data = work / "data"
        with socket.socket() as free:
            free.bind(("127.0.0.1", 0))
            port = free.getsockname()[1]
        init = [str(binaries / "initdb"), "-D", str(data), "-U", "postgres", "--auth=trust", "--encoding=UTF8", "--locale=C", "--no-instructions"]
        if args.pg_share:
            init += ["-L", str(Path(args.pg_share).resolve())]
        subprocess.run(init, check=True, capture_output=True, text=True, env=env)
        start = [str(binaries / "pg_ctl"), "-D", str(data), "-l", str(work / "server.log"), "-o",
                 f"-c listen_addresses='127.0.0.1' -c unix_socket_directories='' -p {port}", "-w", "start"]
        subprocess.run(start, check=True, capture_output=True, text=True, env=env)
        command = [str(binaries / "psql"), "-X", "-q", "-A", "-t", "-h", "127.0.0.1", "-p", str(port),
                   "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose"]

        def sql(statement, app=None):
            result = subprocess.run(command + ["-c", statement], capture_output=True, text=True,
                                    env={**env, **({"PGAPPNAME": app} if app else {})}, timeout=20)
            if result.returncode:
                raise RuntimeError(result.stderr.strip())
            return result.stdout.strip()

        def actor(name, statement, role="authenticated"):
            uid = UID.get(name, "")
            return f"begin; set local role {role}; set local request.jwt.claim.sub = '{uid}'; {statement}; commit;"

        def as_user(name, statement, role="authenticated"):
            return sql(actor(name, statement, role))

        def forbidden(label, statement, code="42501"):
            try:
                sql(statement)
            except RuntimeError as error:
                ok(label, code in str(error))
            else:
                raise AssertionError(label + " unexpectedly succeeded")

        def apply(path):
            sql(Path(path).read_text())

        def wait_for(statement):
            deadline = time.monotonic() + 4
            while time.monotonic() < deadline:
                if sql(statement) == "t":
                    return True
                time.sleep(0.025)
            return False

        def spawn(statement, app):
            return subprocess.Popen(command + ["-c", statement], stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                    text=True, env={**env, "PGAPPNAME": app})

        try:
            version = sql("select version()")
            print(version, flush=True)
            sql("""
                create role anon nologin;
                create role authenticated nologin;
                create role service_role nologin bypassrls;
                create schema auth;
                create table auth.users (
                  id uuid primary key, email text not null unique,
                  raw_user_meta_data jsonb not null default '{}', email_confirmed_at timestamptz
                );
                create function auth.uid() returns uuid language sql stable as $$
                  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
                $$;
                grant usage on schema auth to anon, authenticated, service_role;
                grant execute on function auth.uid() to anon, authenticated, service_role;
                alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
                alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
            """)
            apply(REPO / "supabase/migrations/001_haven_schema_rls.sql")
            apply(REPO / "supabase/migrations/003_haven_v3_upgrade.sql")
            migrations = list((REPO / "supabase/migrations").glob("*_haven_admin_access.sql"))
            assert len(migrations) == 1
            migration = migrations[0]
            apply(migration)
            ok("Migration applies to the existing 001/003 schema")

            for name, uid in UID.items():
                confirmed = "null" if name == "unconfirmed" else "now()"
                sql(f"insert into auth.users values ('{uid}', '{name}@example.invalid', '{{\"full_name\":\"{name}\",\"role\":\"admin\"}}', {confirmed})")
            ok("Signup ignores client-supplied admin metadata", sql("select count(*) from profiles where role = 'customer'") == "6")
            bootstrap = (REPO / "supabase/bootstrap_first_admin.sql").read_text()
            forbidden("First-admin bootstrap fails with unchanged placeholders", bootstrap, "22023")

            def chosen_bootstrap(name, email=None):
                # Replace the assignment only; leave the script's placeholder checks intact.
                return bootstrap.replace("text := 'REPLACE_WITH_EXISTING_AUTH_USER_UUID'", f"text := '{UID[name]}'").replace(
                    "text := 'REPLACE_WITH_CONFIRMED_OWNER_EMAIL'", f"text := '{email or name + '@example.invalid'}'")

            forbidden("First-admin bootstrap rejects an unconfirmed email", chosen_bootstrap("unconfirmed"), "22023")
            forbidden("First-admin bootstrap rejects a UUID/email mismatch", chosen_bootstrap("admin1", "customer1@example.invalid"), "22023")
            sql(chosen_bootstrap("admin1"))
            ok("First-admin bootstrap promotes only the selected confirmed account", sql(f"select role from profiles where id='{UID['admin1']}'") == "admin")
            forbidden("First-admin bootstrap refuses a second bootstrap", chosen_bootstrap("admin2"), "55000")
            sql(f"delete from auth.users where id='{UID['unconfirmed']}'")

            rpc = lambda target, role: f"select public.haven_set_user_role('{UID[target]}', '{role}')"
            as_user("admin1", rpc("admin2", "admin"))
            as_user("admin1", rpc("agent", "agent"))
            ok("Administrator assigns Agent and Admin roles to existing profiles")
            forbidden("Anonymous clients cannot call role RPC", actor("", rpc("customer1", "admin"), "anon"))
            forbidden("Customer cannot promote themselves", actor("customer1", rpc("customer1", "admin")))
            forbidden("Agent cannot promote an account", actor("agent", rpc("customer1", "admin")))
            forbidden("Private helper also checks actor authorization", actor("customer1", f"select haven_private.set_user_role('{UID['customer1']}', 'admin')"))
            forbidden("Admin cannot remove their own role", actor("admin1", rpc("admin1", "customer")))
            forbidden("Unknown roles are rejected", actor("admin1", rpc("customer1", "owner")), "22023")
            forbidden("Unknown accounts are rejected", actor("admin1", "select haven_set_user_role('ffffffff-ffff-4fff-8fff-ffffffffffff','agent')"), "22023")
            updated = json.loads(as_user("admin1", rpc("customer1", "agent")))
            ok("Role RPC returns the persisted profile", updated["role"] == "agent" and updated["id"] == UID["customer1"])
            as_user("admin1", rpc("customer1", "customer"))

            forbidden("Anonymous clients cannot read profiles", actor("", "select * from profiles", "anon"))
            ok("Customer can read only their own profile", as_user("customer1", "select count(*) from profiles") == "1")
            ok("Agent retains operational profile visibility", as_user("agent", "select count(*) from profiles") == "5")
            ok("Admin can read all profiles", as_user("admin1", "select count(*) from profiles") == "5")
            as_user("customer1", f"update profiles set full_name='Customer One' where id='{UID['customer1']}'")
            ok("Customer can change their own display name without recursive RLS", sql(f"select full_name from profiles where id='{UID['customer1']}'") == "Customer One")
            for column, value in [("role", "'admin'"), ("email", "'spoof@example.invalid'"), ("id", f"'{UID['unconfirmed']}'"), ("created_at", "now()")]:
                forbidden(f"Customer cannot directly update profile {column}", actor("customer1", f"update profiles set {column}={value} where id='{UID['customer1']}'"))
            ok("Customer cannot update another person's name", as_user("customer1", f"with changed as (update profiles set full_name='Spoof' where id='{UID['customer2']}' returning id) select count(*) from changed") == "0")
            forbidden("Client cannot insert an elevated profile", actor("customer1", f"insert into profiles values ('{UID['unconfirmed']}','x@example.invalid','x','admin',now())"))
            forbidden("Client cannot delete their own profile", actor("customer1", f"delete from profiles where id='{UID['customer1']}'"))
            sql("grant update on profiles to authenticated")
            forbidden("Profile trigger blocks promotion even after accidental broad UPDATE grant", actor("customer1", f"update profiles set role='admin' where id='{UID['customer1']}'"))
            apply(migration)
            ok("Migration rerun restores narrow column privileges")

            for number, price, status in [(1, 1000000, "Available"), (2, 2000000, "Available"), (3, 3000000, "Sold"), (4, 4000000, "Available")]:
                sql(f"insert into properties (id,title,address,price,price_raw,beds,baths,sqft,type,status,img,agent_name,description,year_built) values ({number},'Property {number}','Test address','PHP {price}',{price},2,1,80,'Apartment','{status}','https://example.invalid/test.png','Agent','Synthetic test listing',2020)")
            ok("Anonymous showcase retains public property reads", as_user("", "select count(*) from properties", "anon") == "4")
            ok("Anonymous hold-expiration RPC remains callable", as_user("", "select expire_overdue_reservations()", "anon") == "0")
            ok("Customer cannot modify property price", as_user("customer1", "with changed as (update properties set price_raw=1 where id=1 returning id) select count(*) from changed") == "0")
            as_user("admin1", "insert into properties (id,title,address,price,price_raw,beds,baths,sqft,type,img,agent_name,description,year_built) values (10,'Admin listing','Test','PHP 5000000',5000000,2,1,100,'Villa','https://example.invalid/image','Admin','Synthetic',2024)")
            as_user("admin1", "update properties set title='Updated by Admin' where id=10")
            ok("Admin can create and edit properties", sql("select title from properties where id=10") == "Updated by Admin")
            as_user("admin1", "delete from properties where id=10")
            ok("Admin can delete the isolated test listing", sql("select count(*) from properties where id=10") == "0")
            as_user("agent", "update properties set title='Updated by Agent' where id=2")
            ok("Agent property-management permissions are preserved", sql("select title from properties where id=2") == "Updated by Agent")

            for name, number, prop in [("customer1", 1, 1), ("customer2", 2, 4)]:
                as_user(name, f"insert into inquiries (id,user_id,property_id,property_title,agent_name,name,email,phone,message) values ({number},'{UID[name]}',{prop},'Property {prop}','Agent','{name}','{name}@example.invalid','000','Test inquiry')")
                as_user(name, f"insert into reservations (id,user_id,property_id,property_title,agent_name,client_name,client_email,client_phone,viewing_date,status) values ({number},'{UID[name]}',{prop},'Property {prop}','Agent','{name}','{name}@example.invalid','000',current_date+1,'confirmed')")
                as_user(name, f"insert into revenues (id,user_id,property_id,reservation_id,property_title,client_name,mode_type,ref_no,down_payment,total_revenue,verified,status) values ({number},'{UID[name]}',{prop},{number},'Property {prop}','{name}','Bank Transfer','HAVEN-TEST-{number}',{number*100000},1000000,true,'verified')")
                as_user(name, f"insert into viewing_appointments (id,user_id,property_id,property_title,agent_name,client_name,client_email,client_phone,scheduled_at) values ({number},'{UID[name]}',{prop},'Property {prop}','Agent','{name}','{name}@example.invalid','000',now()+interval '1 day')")
            ok("Customer reservations cannot self-approve on insert", sql("select count(*) from reservations where status='pending'") == "2")
            ok("Customer payments cannot self-verify on insert", sql("select count(*) from revenues where status='pending' and verified=false") == "2")
            for table in ("inquiries", "reservations", "revenues", "viewing_appointments"):
                ok(f"Customer isolation preserved for {table}", as_user("customer1", f"select count(*) from {table}") == "1")
                ok(f"Admin can read all {table}", as_user("admin1", f"select count(*) from {table}") == "2")
            as_user("admin1", "update reservations set status='confirmed',approved_by=auth.uid(),approved_at=now() where id=1")
            as_user("admin1", "update revenues set status='verified',verified=true where id=1")
            as_user("admin1", "update viewing_appointments set status='confirmed' where id=1")
            ok("Admin can approve reservations", sql("select status from reservations where id=1") == "confirmed")
            ok("Admin can verify payments with their actor ID", sql(f"select verified and status='verified' and verified_by='{UID['admin1']}' from revenues where id=1") == "t")
            ok("Admin can confirm viewing appointments", sql("select status from viewing_appointments where id=1") == "confirmed")
            ok("Customer cannot verify another payment", as_user("customer2", "with changed as (update revenues set verified=true,status='verified' where id=1 returning id) select count(*) from changed") == "0")
            forbidden("Customer cannot approve their own reservation", actor("customer2", "update reservations set status='confirmed' where id=2"))

            as_user("customer1", f"insert into inquiry_messages (inquiry_id,sender_id,sender_role,sender_name,body) values (1,'{UID['admin1']}','admin','Spoof','Customer message')")
            ok("Message identity ignores customer-supplied staff identity", sql(f"select sender_id='{UID['customer1']}' and sender_role='customer' and sender_name='Customer One' from inquiry_messages where body='Customer message'") == "t")
            forbidden("Customer cannot send into another customer's conversation", actor("customer2", "insert into inquiry_messages (inquiry_id,sender_name,body) values (1,'customer2','Forbidden')"))
            ok("Customer cannot read another customer's messages", as_user("customer2", "select count(*) from inquiry_messages where inquiry_id=1") == "0")
            as_user("admin1", f"insert into inquiry_messages (inquiry_id,sender_id,sender_role,sender_name,body) values (1,'{UID['customer1']}','customer','Spoof','Admin reply')")
            ok("Admin message records its actual Admin identity", sql(f"select sender_id='{UID['admin1']}' and sender_role='admin' and sender_name='admin1' from inquiry_messages where body='Admin reply'") == "t")
            ok("Admin reply marks inquiry responded", sql("select status from inquiries where id=1") == "responded")
            as_user("agent", "insert into inquiry_messages (inquiry_id,sender_name,body) values (1,'Agent','Agent reply')")
            ok("Agent messaging remains functional", sql("select sender_role from inquiry_messages where body='Agent reply'") == "agent")

            for name, role in [("", "anon"), ("customer1", "authenticated"), ("agent", "authenticated")]:
                forbidden(f"{name or 'Anonymous'} cannot access Admin overview", actor(name, "select haven_admin_overview()", role))
            overview = json.loads(as_user("admin1", "select haven_admin_overview()"))
            expected = {
                "profiles": {"total": 5, "customer": 2, "agent": 1, "admin": 2},
                "properties": {"total": 4, "available": 1, "reserved": 2, "sold": 1, "listed_value": 7000000},
                "inquiries": {"total": 2, "pending": 1},
                "reservations": {"pending": 1, "confirmed": 1},
                "payments": {"pending": 1, "verified": 1, "rejected": 0, "verified_down_payment": 100000, "pending_down_payment": 200000},
                "viewings": {"requested": 1, "confirmed": 1},
            }
            ok("Admin overview returns exact database-wide aggregates", all(overview[key] == value for key, value in expected.items()) and bool(overview.get("generated_at")))
            as_user("agent", "update revenues set status='rejected',rejection_reason='Isolated test rejection' where id=2")
            ok("Agent payment review permissions are preserved", sql("select status from revenues where id=2") == "rejected")
            as_user("customer2", "update reservations set status='cancelled' where id=2")
            as_user("customer2", "update viewing_appointments set status='cancelled' where id=2")
            ok("Customer cancellation releases its held property", sql("select status from properties where id=4") == "Available")
            ok("Customer can cancel its own viewing", sql("select status from viewing_appointments where id=2") == "cancelled")

            as_user("admin1", rpc("admin2", "agent"))
            forbidden("Revoked Admin loses role API access without JWT refresh", actor("admin2", rpc("customer1", "admin")))
            forbidden("Owner SQL cannot demote the last administrator", f"update profiles set role='customer' where id='{UID['admin1']}'", "23514")
            forbidden("Owner SQL cannot delete the last administrator", f"delete from profiles where id='{UID['admin1']}'", "23514")
            forbidden("Deleting the last Admin's Auth user is also rejected", f"delete from auth.users where id='{UID['admin1']}'", "23514")
            as_user("admin1", rpc("admin2", "admin"))

            # Deliberate overlap: A demotes B, while B blocks on the same mutex.
            first = spawn(actor("admin1", rpc("admin2", "customer") + "; select pg_sleep(1)"), "haven-race-a")
            assert wait_for("select exists(select 1 from pg_locks l join pg_stat_activity a using(pid) where a.application_name='haven-race-a' and l.locktype='advisory' and l.granted)")
            second = spawn(actor("admin2", rpc("admin1", "customer")), "haven-race-b")
            overlapping = wait_for("select exists(select 1 from pg_locks l join pg_stat_activity a using(pid) where a.application_name='haven-race-b' and l.locktype='advisory' and not l.granted)")
            first_out, first_error = first.communicate(timeout=10)
            second_out, second_error = second.communicate(timeout=10)
            ok("Concurrent reciprocal demotions serialize and preserve one Admin", overlapping and first.returncode == 0 and second.returncode != 0 and "42501" in second_error and sql("select count(*) from profiles where role='admin'") == "1")

            sql(f"update profiles set role='admin' where id='{UID['admin2']}'")
            stale = spawn(f"begin isolation level repeatable read; set local role authenticated; set local request.jwt.claim.sub='{UID['admin2']}'; select role from profiles where id='{UID['admin2']}'; select pg_sleep(1); {rpc('admin1','customer')}; commit;", "haven-stale-role")
            assert wait_for("select exists(select 1 from pg_stat_activity where application_name='haven-stale-role' and wait_event='PgSleep')")
            as_user("admin1", rpc("admin2", "customer"))
            stale_out, stale_error = stale.communicate(timeout=10)
            ok("Stale REPEATABLE READ actor cannot retain revoked Admin rights", stale.returncode != 0 and "40001" in stale_error and sql("select count(*) from profiles where role='admin'") == "1")

            sql(f"update profiles set role='admin' where id='{UID['admin2']}'")
            stale_owner = spawn(f"begin isolation level repeatable read; select count(*) from profiles where role='admin'; select pg_sleep(1); update profiles set role='customer' where id='{UID['admin1']}'; commit;", "haven-stale-owner")
            assert wait_for("select exists(select 1 from pg_stat_activity where application_name='haven-stale-owner' and wait_event='PgSleep')")
            sql(f"update profiles set role='customer' where id='{UID['admin2']}'")
            owner_out, owner_error = stale_owner.communicate(timeout=10)
            ok("Last-Admin guard also rejects stale privileged snapshots", stale_owner.returncode != 0 and "40001" in owner_error and sql("select count(*) from profiles where role='admin'") == "1")

            before = sql("select jsonb_build_object('profiles',(select count(*) from profiles),'properties',(select count(*) from properties),'messages',(select count(*) from inquiry_messages),'revenues',(select count(*) from revenues))")
            apply(migration)
            after = sql("select jsonb_build_object('profiles',(select count(*) from profiles),'properties',(select count(*) from properties),'messages',(select count(*) from inquiry_messages),'revenues',(select count(*) from revenues))")
            ok("Migration rerun preserves all fixture records and Admin role", before == after and sql("select count(*) from profiles where role='admin'") == "1")
            ok("RLS stays enabled on all seven application tables", sql("select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in ('profiles','properties','inquiries','reservations','revenues','inquiry_messages','viewing_appointments') and c.relrowsecurity") == "7")
            ok("Exposed Admin RPCs use SECURITY INVOKER", sql("select bool_and(not p.prosecdef) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('haven_set_user_role','haven_admin_overview')") == "t")
            ok("Anonymous clients cannot execute private role helpers", sql("select not has_function_privilege('anon','haven_private.set_user_role(uuid,text)','execute') and not has_function_privilege('anon','haven_private.current_profile_role()','execute')") == "t")
            report = {"status": "PASS", "engine": version, "checks": len(checks), "passed": checks,
                      "scope": "Disposable local PostgreSQL cluster; real RLS, grants, triggers, RPCs, and concurrent SQL transactions.",
                      "limitations": "Supabase hosted API/Auth/PostgREST/Realtime and live project not exercised; auth.uid is an isolated test fixture."}
            if args.report:
                Path(args.report).write_text(json.dumps(report, indent=2) + "\n")
            print(f"\nPASS: {len(checks)} PostgreSQL checks. Hosted Supabase deployment is NOT TESTED.", flush=True)
        finally:
            subprocess.run([str(binaries / "pg_ctl"), "-D", str(data), "-m", "immediate", "-w", "stop"], capture_output=True, text=True, env=env)


if __name__ == "__main__":
    main()
