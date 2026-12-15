import os
import re
import secrets
import sqlite3
from contextlib import asynccontextmanager, closing
from datetime import date
from hashlib import sha256
from pathlib import Path
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi import Path as PathParam
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, StrictBool, StringConstraints, field_validator

ROOT = Path(__file__).resolve().parent
DATABASE = Path(os.getenv("TASKS_DB", ROOT / "data/tasks.sqlite3"))


@asynccontextmanager
async def lifespan(app: FastAPI):
    DATABASE.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(DATABASE)) as db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS tasks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                owner TEXT NOT NULL,
                title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 300),
                done INTEGER NOT NULL DEFAULT 0 CHECK(done IN (0, 1))
            );
            CREATE INDEX IF NOT EXISTS tasks_by_owner ON tasks(owner, id);
        """)
        columns = {row[1] for row in db.execute("PRAGMA table_info(tasks)")}
        with db:
            if "priority" not in columns:
                db.execute("ALTER TABLE tasks ADD COLUMN priority INTEGER NOT NULL DEFAULT 0")
            if "due" not in columns:
                db.execute("ALTER TABLE tasks ADD COLUMN due TEXT")
    yield


app = FastAPI(title="По плану", lifespan=lifespan)


def connection():
    with closing(sqlite3.connect(DATABASE, check_same_thread=False)) as db:
        db.row_factory = sqlite3.Row
        yield db


def current_owner(request: Request, response: Response) -> str:
    token = request.cookies.get("visitor", "")
    if not re.fullmatch(r"[a-f0-9]{64}", token):
        token = secrets.token_hex(32)
        response.set_cookie(
            "visitor", token, max_age=365 * 86400, httponly=True,
            samesite="lax", secure=request.url.scheme == "https",
        )
    response.headers["Cache-Control"] = "private, no-store"
    return sha256(token.encode()).hexdigest()


Database = Annotated[sqlite3.Connection, Depends(connection)]
Owner = Annotated[str, Depends(current_owner)]
TaskId = Annotated[int, PathParam(gt=0, le=2**63 - 1)]


class NewTask(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: Annotated[str, StringConstraints(
        strip_whitespace=True, min_length=1, max_length=300, pattern=r"^[^\x00]+$"
    )]
    priority: Literal[0, 1, 2, 3] = 0
    due: date | None = None

    @field_validator("due", mode="before")
    @classmethod
    def calendar_day(cls, value):
        if value is not None and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(value)):
            raise ValueError("Use YYYY-MM-DD")
        return value


class CreateTask(NewTask):
    done: StrictBool = False


class StatusChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    done: StrictBool


class Task(NewTask):
    id: int
    done: bool


def get_task(db, owner, task_id):
    row = db.execute(
        "SELECT id, title, done, priority, due FROM tasks WHERE id = ? AND owner = ?",
        (task_id, owner),
    ).fetchone()
    if not row:
        raise HTTPException(404, "Задача не найдена")
    return Task(**row)


@app.get("/api/tasks")
def list_tasks(db: Database, owner: Owner) -> list[Task]:
    rows = db.execute(
        "SELECT id, title, done, priority, due FROM tasks WHERE owner = ? ORDER BY id DESC", (owner,)
    )
    return [Task(**row) for row in rows]


@app.post("/api/tasks", status_code=201)
def create_task(data: CreateTask, db: Database, owner: Owner) -> Task:
    with db:
        result = db.execute(
            "INSERT INTO tasks(owner, title, priority, due, done) VALUES (?, ?, ?, ?, ?)",
            (owner, data.title, data.priority, data.due.isoformat() if data.due else None, data.done),
        )
    return Task(id=result.lastrowid, **data.model_dump())


@app.patch("/api/tasks/{task_id}")
def change_status(task_id: TaskId, data: StatusChange, db: Database, owner: Owner) -> Task:
    with db:
        db.execute(
            "UPDATE tasks SET done = ? WHERE id = ? AND owner = ?",
            (data.done, task_id, owner),
        )
        return get_task(db, owner, task_id)


@app.put("/api/tasks/{task_id}")
def edit_task(task_id: TaskId, data: NewTask, db: Database, owner: Owner) -> Task:
    with db:
        db.execute(
            "UPDATE tasks SET title = ?, priority = ?, due = ? WHERE id = ? AND owner = ?",
            (data.title, data.priority, data.due.isoformat() if data.due else None, task_id, owner),
        )
        return get_task(db, owner, task_id)


@app.delete("/api/tasks/{task_id}", status_code=204)
def delete_task(task_id: TaskId, db: Database, owner: Owner):
    with db:
        result = db.execute(
            "DELETE FROM tasks WHERE id = ? AND owner = ?", (task_id, owner)
        )
        if not result.rowcount:
            raise HTTPException(404, "Задача не найдена")


app.mount("/", StaticFiles(directory=ROOT / "static", html=True))
