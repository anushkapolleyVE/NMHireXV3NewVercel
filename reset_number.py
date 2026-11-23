"""
Script to clear contact history for candidate phone number(s)
so the system allows sending outreach messages to them again.

Enhanced with:
- Multiple phone numbers support
- Clear reporting of candidates not found
- Automatic recording into persistent database history
- Reusable logic shared with Contact History Manager frontend
"""

import sys
import os

# Ensure backend module can be imported
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "backend")))
sys.path.insert(0, os.path.abspath(os.path.dirname(__file__)))

from app.database import SessionLocal
from app.contact_history import reset_phones_contact_history


def clear_candidate_outreach_history(target_phones: list[str] = None, clear_all: bool = False):
    """
    Clears contact history & resets recruitment status.
    
    :param target_phones: List of phone numbers to reset (e.g. ["917439717970", "9876543210"])
    :param clear_all: If True, resets ALL contacted candidates across the database.
    """
    db = SessionLocal()
    try:
        if clear_all:
            print("⚠️ CLEARING CONTACT HISTORY FOR ALL CANDIDATES...")
        elif target_phones:
            print(f"🔍 Searching for candidates with phone numbers: {target_phones}")

        result = reset_phones_contact_history(
            db=db,
            target_phones=target_phones,
            clear_all=clear_all,
        )

        if clear_all:
            print(f"✅ Reset complete: Cleared {result['summary']['contacts_deleted']} contact logs and reset {result['summary']['job_candidates_reset']} job candidates.")
            return

        if not target_phones:
            print("❌ No phone numbers provided. Please add phone numbers to `target_phones`.")
            return

        for r in result.get("results", []):
            phone = r["phone"]
            if r["found"]:
                print(f"\n👤 Found Candidate: '{r['candidate_name']}' (Phone: {phone})")
                print(f"   ✅ Deleted {r['contacts_deleted']} contact logs from `candidate_contacts`.")
                print(f"   ✅ Reset {r['job_candidates_reset']} job candidate records back to status 'NEW'.")
            else:
                print(f"\n⚠️ No candidate found matching phone: {phone}")

        summary = result.get("summary", {})
        print(f"\n🎉 Done! Summary: {summary.get('total_found', 0)} found & reset, {summary.get('total_not_found', 0)} not found.")
        print("You can now send the message to these phone numbers again.")

    except Exception as e:
        print(f"❌ Error during cleanup: {e}")
    finally:
        db.close()


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(
        description="Clear contact history & reset JobCandidate status to 'NEW' for candidate phone number(s)."
    )
    parser.add_argument(
        "phones",
        nargs="*",
        help="Phone number(s) to reset (e.g. 7439717970 9679186577).",
    )
    parser.add_argument(
        "--all",
        action="store_true",
        help="Reset ALL candidates across the database.",
    )
    args = parser.parse_args()

    if args.all:
        clear_candidate_outreach_history(clear_all=True)
    elif args.phones:
        clear_candidate_outreach_history(target_phones=args.phones, clear_all=False)
    else:
        # Prompt interactively if no arguments provided
        user_input = input("Enter phone number(s) to reset (separated by space or comma): ").strip()
        if user_input:
            input_phones = [p.strip() for p in user_input.replace(",", " ").split() if p.strip()]
            clear_candidate_outreach_history(target_phones=input_phones, clear_all=False)
        else:
            print("No phone numbers entered. Exiting.")

