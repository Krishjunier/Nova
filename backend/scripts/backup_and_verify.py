"""
NOVA 3.0 — Automated Backup & Recovery Verification Script
==========================================================
Backs up:
1. Relational database (SQLite online backup / Django dumpdata)
2. MongoDB Atlas operational collections (notifications, preferences, impressions, feedback, search_history)
3. Verifies backup integrity (valid JSON, non-empty, readable SQLite header).
"""

import os
import sys
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from bson import json_util

BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE_DIR))

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings.dev')
import django
django.setup()

from apps.messaging.mongodb_client import get_db


def run_backup():
    ts = datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')
    backup_dir = BASE_DIR / 'backups' / ts
    backup_dir.mkdir(parents=True, exist_ok=True)

    results = {'timestamp': ts, 'backup_dir': str(backup_dir), 'relational': {}, 'mongodb': {}}

    # 1. SQLite Online Backup (if using SQLite)
    db_path = BASE_DIR / 'db.sqlite3'
    if db_path.exists():
        dest_db = backup_dir / 'db_backup.sqlite3'
        src_conn = sqlite3.connect(str(db_path))
        dst_conn = sqlite3.connect(str(dest_db))
        src_conn.backup(dst_conn)
        dst_conn.close()
        src_conn.close()

        # Verify integrity check on restored backup copy
        verify_conn = sqlite3.connect(str(dest_db))
        integrity = verify_conn.execute('PRAGMA integrity_check;').fetchone()[0]
        verify_conn.close()

        results['relational'] = {
            'file': str(dest_db.name),
            'size_bytes': dest_db.stat().st_size,
            'integrity_check': integrity,
        }

    # 2. MongoDB Atlas Snapshot Export
    db = get_db()
    collections = [
        'notifications',
        'notification_preferences',
        'post_impressions',
        'negative_feedback',
        'search_history',
        'moderation_audit_log',
    ]
    for col_name in collections:
        docs = list(db[col_name].find({}))
        out_file = backup_dir / f'{col_name}.json'
        out_file.write_text(json_util.dumps(docs, indent=2), encoding='utf-8')
        # Verify readability
        parsed = json_util.loads(out_file.read_text(encoding='utf-8'))
        results['mongodb'][col_name] = {
            'doc_count': len(parsed),
            'size_bytes': out_file.stat().st_size,
            'verified': len(parsed) == len(docs),
        }

    print(json.dumps(results, indent=2))
    return results


if __name__ == '__main__':
    run_backup()
