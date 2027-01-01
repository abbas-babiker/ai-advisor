"""The list of conversations shown in the sidebar: one row per conversation, with a title and a date.

The messages are not stored here. They live in the checkpointer, in the same SQLite file.
"""

import sqlite3
from contextlib import closing

CREATE_TABLE = """
CREATE TABLE IF NOT EXISTS conversations (
    conversation_id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
)
"""


def connect(database_path: str) -> sqlite3.Connection:
    # shortcut: a new connection per call, so nothing is shared between server threads,
    # upgrade to a connection pool if the list is read very often.
    connection = sqlite3.connect(database_path)
    connection.execute(CREATE_TABLE)
    return connection


def add_conversation(database_path: str, conversation_id: str, title: str) -> None:
    # "with connection" commits the insert, closing() closes the connection afterwards.
    with closing(connect(database_path)) as connection, connection:
        insert = "INSERT INTO conversations (conversation_id, title) VALUES (?, ?)"
        connection.execute(insert, (conversation_id, title))


def list_conversations(database_path: str) -> list[dict]:
    query = "SELECT conversation_id, title, created_at FROM conversations ORDER BY created_at DESC, rowid DESC"
    with closing(connect(database_path)) as connection:
        rows = connection.execute(query).fetchall()
    return [{"conversation_id": row[0], "title": row[1], "created_at": row[2]} for row in rows]


def delete_conversation(database_path: str, conversation_id: str) -> bool:
    """Return False when there is no such conversation."""
    with closing(connect(database_path)) as connection, connection:
        deleted = connection.execute("DELETE FROM conversations WHERE conversation_id = ?", (conversation_id,))
        return deleted.rowcount > 0
