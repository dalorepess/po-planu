import os
import re
import secrets
import sqlite3
from contextlib import asynccontextmanager, closing
from hashlib import sha256
from pathlib import Path
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi import Path as PathParam
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, StrictBool, StringConstraints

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
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300, pattern=r"^[^\x00]+$")]


class StatusChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    done: StrictBool


class Task(BaseModel):
    id: int
    title: str
    done: bool


@app.get("/api/tasks")
def list_tasks(db: Database, owner: Owner) -> list[Task]:
    rows = db.execute(
        "SELECT id, title, done FROM tasks WHERE owner = ? ORDER BY id DESC", (owner,)
    )
    return [Task(**row) for row in rows]


@app.post("/api/tasks", status_code=201)
def create_task(data: NewTask, db: Database, owner: Owner) -> Task:
    with db:
        result = db.execute(
            "INSERT INTO tasks(owner, title) VALUES (?, ?)", (owner, data.title)
        )
    return Task(id=result.lastrowid, title=data.title, done=False)


@app.patch("/api/tasks/{task_id}")
def change_status(task_id: TaskId, data: StatusChange, db: Database, owner: Owner) -> Task:
    with db:
        result = db.execute(
            "UPDATE tasks SET done = ? WHERE id = ? AND owner = ?",
            (data.done, task_id, owner),
        )
        if not result.rowcount:
            raise HTTPException(404, "Задача не найдена")
        row = db.execute(
            "SELECT id, title, done FROM tasks WHERE id = ? AND owner = ?", (task_id, owner)
        ).fetchone()
    return Task(**row)


@app.delete("/api/tasks/{task_id}", status_code=204)
def delete_task(task_id: TaskId, db: Database, owner: Owner):
    with db:
        result = db.execute(
            "DELETE FROM tasks WHERE id = ? AND owner = ?", (task_id, owner)
        )
        if not result.rowcount:
            raise HTTPException(404, "Задача не найдена")


app.mount("/", StaticFiles(directory=ROOT / "static", html=True))
