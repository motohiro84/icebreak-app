"use client";

import { useMemo, useState } from "react";
import type { AnalysisData, AnalysisKey, AnalysisRow, AnalysisValue } from "@/lib/admin-data";

type Role = "admin" | "operator" | "member";
type Member = { id: string; displayName: string; role: Role; isActive: boolean };
type Topic = {
  id: string; type: string; text: string; category: string; disclosureLevel: string;
  isHidden: boolean; choiceA: string | null; choiceB: string | null;
};

const roleLabel: Record<Role, string> = { admin: "管理者", operator: "運用", member: "一般" };
const dataLabels: Record<AnalysisKey, string> = {
  rooms: "ルーム", questions: "出題", answers: "個人回答", guesses: "推理結果", votes: "嘘つき投票", work: "ワーク回答",
};

export function AdminClient({ me, initial }: {
  me: { id: string; role: Role };
  initial: { members: Member[]; topics: Topic[]; analysis: AnalysisData };
}) {
  const [tab, setTab] = useState<"members" | "topics" | "data">("members");
  const [members, setMembers] = useState(initial.members);
  const [topics, setTopics] = useState(initial.topics);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function act(body: unknown) {
    setError(""); setSuccess("");
    const response = await fetch("/api/admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { setError(data.error ?? "操作に失敗しました"); return null; }
    setSuccess("変更を保存しました");
    return data;
  }

  async function changeRole(member: Member, role: Role) {
    if (role === member.role) return;
    const confirmation = prompt(`「${member.displayName}」のロールを ${roleLabel[role]} に変更します。\n確認のため表示名を入力してください。`);
    if (confirmation === null) return;
    const data = await act({ action: "updateUser", id: member.id, role, confirmation });
    if (data) setMembers((current) => current.map((item) => item.id === member.id ? { ...item, role } : item));
  }

  async function toggleActive(member: Member) {
    let confirmation: string | undefined;
    if (member.role === "admin" && member.isActive) {
      const typed = prompt(`管理者「${member.displayName}」を無効化します。\n確認のため表示名を入力してください。`);
      if (typed === null) return;
      confirmation = typed;
    } else if (!confirm(`${member.displayName}を${member.isActive ? "無効化" : "有効化"}しますか？`)) return;
    const data = await act({ action: "updateUser", id: member.id, isActive: !member.isActive, confirmation });
    if (data) setMembers((current) => current.map((item) => item.id === member.id ? { ...item, isActive: !item.isActive } : item));
  }

  return <div className="stack" style={{ paddingBottom: 64 }}>
    <section>
      <div className="eyebrow">Administration</div>
      <h1 style={{ fontSize: "2.4rem", letterSpacing: "-.05em", margin: "5px 0" }}>コミュニティ管理</h1>
      <p className="muted">現在の権限：<b>{roleLabel[me.role]}</b>。メンバー、お題、蓄積データを管理します。</p>
    </section>
    <nav className="card admin-tabs">
      {([ ["members", "メンバー"], ["topics", "お題"], ["data", "分析・CSV"] ] as const).map(([id, label]) =>
        <button key={id} className={`btn ${tab === id ? "btn-primary" : "btn-soft"}`} onClick={() => setTab(id)}>{label}</button>)}
    </nav>
    {error && <div className="alert">{error}</div>}
    {success && <div className="alert success">{success}</div>}

    {tab === "members" && <section className="card panel stack">
      <div><h2 style={{ margin: 0 }}>メンバー管理</h2><p className="muted">ロール変更は管理者だけが実行できます。運用担当は管理者を変更できません。</p></div>
      <form className="grid2" onSubmit={async (event) => {
        event.preventDefault(); const data = await act({ action: "addUser", name });
        if (data) { setMembers((current) => [...current, data.user]); setName(""); }
      }}>
        <input className="field" value={name} onChange={(event) => setName(event.target.value)} placeholder="新しいメンバーの表示名" required/>
        <button className="btn btn-primary">一般メンバーとして追加</button>
      </form>
      <div className="divider"/>
      {members.map((member) => {
        const isSelf = member.id === me.id;
        const operatorBlocked = me.role === "operator" && member.role === "admin";
        return <div className="member-admin-row" key={member.id}>
          <div><b>{member.displayName}{isSelf ? "（自分）" : ""}</b><div className="member-list"><span className={`pill role-${member.role}`}>{roleLabel[member.role]}</span>{!member.isActive && <span className="pill inactive">無効</span>}</div></div>
          <div className="member-admin-actions">
            {me.role === "admin" ? <select className="field role-select" value={member.role} disabled={isSelf} onChange={(event) => void changeRole(member, event.target.value as Role)} aria-label={`${member.displayName}のロール`}>
              <option value="admin">管理者</option><option value="operator">運用</option><option value="member">一般</option>
            </select> : <span className="pill">ロール変更不可</span>}
            <button className="btn btn-danger" disabled={isSelf || operatorBlocked} onClick={() => void toggleActive(member)}>{member.isActive ? "無効化" : "有効化"}</button>
          </div>
        </div>;
      })}
    </section>}

    {tab === "topics" && <TopicPanel topics={topics} setTopics={setTopics} act={act}/>} 
    {tab === "data" && <AnalysisPanel data={initial.analysis}/>} 
  </div>;
}

function TopicPanel({ topics, setTopics, act }: {
  topics: Topic[]; setTopics: React.Dispatch<React.SetStateAction<Topic[]>>;
  act: (body: unknown) => Promise<Record<string, unknown> | null>;
}) {
  const [query, setQuery] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [draft, setDraft] = useState({ type: "choice2", text: "", choiceA: "", choiceB: "", category: "", disclosureLevel: "軽い" });
  const visible = topics.filter((topic) => `${topic.text} ${topic.category} ${topic.disclosureLevel}`.toLowerCase().includes(query.toLowerCase()));
  return <section className="card panel stack">
    <div className="panel-heading"><div><h2 style={{ margin: 0 }}>お題管理 <span className="pill">{topics.length}問</span></h2><p className="muted">検索、追加、表示・非表示を管理できます。</p></div><button className="btn btn-primary" onClick={() => setShowAdd((value) => !value)}>＋ お題を追加</button></div>
    {showAdd && <form className="host-box stack" onSubmit={async (event) => {
      event.preventDefault(); const data = await act({ action: "addTopic", ...draft });
      if (data?.topic) { setTopics((current) => [...current, data.topic as Topic]); setDraft({ type: "choice2", text: "", choiceA: "", choiceB: "", category: "", disclosureLevel: "軽い" }); setShowAdd(false); }
    }}>
      <div className="grid2"><label><span className="label">ゲーム</span><select className="field" value={draft.type} onChange={(event) => setDraft({ ...draft, type: event.target.value })}><option value="choice2">多数派</option><option value="who_said">誰の回答？</option></select></label><label><span className="label">自己開示の深さ</span><select className="field" value={draft.disclosureLevel} onChange={(event) => setDraft({ ...draft, disclosureLevel: event.target.value })}><option>軽い</option><option>普通</option><option>深い</option></select></label></div>
      <label><span className="label">お題</span><textarea className="field" value={draft.text} onChange={(event) => setDraft({ ...draft, text: event.target.value })} required/></label>
      {draft.type === "choice2" && <div className="grid2"><input className="field" value={draft.choiceA} onChange={(event) => setDraft({ ...draft, choiceA: event.target.value })} placeholder="選択肢A" required/><input className="field" value={draft.choiceB} onChange={(event) => setDraft({ ...draft, choiceB: event.target.value })} placeholder="選択肢B" required/></div>}
      <input className="field" value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })} placeholder="カテゴリ" required/>
      <button className="btn btn-primary">保存</button>
    </form>}
    <input className="field" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="お題・カテゴリ・深さで検索"/>
    <div className="topic-admin-list">{visible.map((topic) => <div className="topic-admin-row" key={topic.id} style={{ opacity: topic.isHidden ? .55 : 1 }}><div><b>{topic.text}</b><small className="muted">{topic.type === "choice2" ? "多数派" : "誰の回答？"} · {topic.category} · {topic.disclosureLevel}</small></div><button className="btn btn-soft" onClick={async () => { const data = await act({ action: "toggleTopic", id: topic.id, hidden: !topic.isHidden }); if (data) setTopics((current) => current.map((item) => item.id === topic.id ? { ...item, isHidden: !item.isHidden } : item)); }}>{topic.isHidden ? "表示" : "非表示"}</button></div>)}</div>
  </section>;
}

function AnalysisPanel({ data }: { data: AnalysisData }) {
  const [dataset, setDataset] = useState<AnalysisKey>("rooms");
  return <section className="card panel stack analysis-panel">
    <div className="panel-heading"><div><h2 style={{ margin: 0 }}>データ分析</h2><p className="muted">表は検索・列フィルター・並び替えに対応。CSVは同じデータを出力します。</p></div><a className="btn btn-primary" href={`/api/admin/export?type=${dataset}`}>{dataLabels[dataset]} CSV</a></div>
    <div className="dataset-tabs">{(Object.keys(dataLabels) as AnalysisKey[]).map((key) => <button className={`btn ${dataset === key ? "btn-primary" : "btn-soft"}`} key={key} onClick={() => setDataset(key)}>{dataLabels[key]} <span className="pill">{data[key].length}</span></button>)}</div>
    <DataTable key={dataset} rows={data[dataset]}/>
  </section>;
}

function DataTable({ rows }: { rows: AnalysisRow[] }) {
  const columns = useMemo(() => rows[0] ? Object.keys(rows[0]) : [], [rows]);
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [sort, setSort] = useState<{ column: string; direction: "asc" | "desc" } | null>(null);
  const shown = useMemo(() => {
    const normalized = query.toLowerCase();
    const filtered = rows.filter((row) => {
      if (normalized && !Object.values(row).some((value) => display(value).toLowerCase().includes(normalized))) return false;
      return columns.every((column) => !filters[column] || display(row[column]).toLowerCase().includes(filters[column]!.toLowerCase()));
    });
    if (!sort) return filtered;
    return [...filtered].sort((a, b) => compare(a[sort.column], b[sort.column]) * (sort.direction === "asc" ? 1 : -1));
  }, [rows, query, filters, columns, sort]);
  if (!rows.length) return <div className="empty-table"><div>📭</div><p>表示できるデータはまだありません。</p></div>;
  function toggleSort(column: string) { setSort((current) => current?.column === column ? { column, direction: current.direction === "asc" ? "desc" : "asc" } : { column, direction: "asc" }); }
  return <div className="stack">
    <div className="table-toolbar"><input className="field" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="表全体を検索"/><span className="pill">{shown.length} / {rows.length}件</span></div>
    <div className="table-scroll"><table className="data-table"><thead><tr>{columns.map((column) => <th key={column}><button onClick={() => toggleSort(column)}>{column} {sort?.column === column ? sort.direction === "asc" ? "↑" : "↓" : "↕"}</button></th>)}</tr><tr className="filter-row">{columns.map((column) => <th key={column}><input value={filters[column] ?? ""} onChange={(event) => setFilters({ ...filters, [column]: event.target.value })} placeholder="絞り込み" aria-label={`${column}で絞り込み`}/></th>)}</tr></thead><tbody>{shown.map((row, index) => <tr key={index}>{columns.map((column) => <td key={column}>{display(row[column])}</td>)}</tr>)}</tbody></table></div>
  </div>;
}

function display(value: AnalysisValue | undefined) { if (typeof value === "boolean") return value ? "はい" : "いいえ"; return String(value ?? ""); }
function compare(a: AnalysisValue | undefined, b: AnalysisValue | undefined) { if (typeof a === "number" && typeof b === "number") return a - b; return display(a).localeCompare(display(b), "ja", { numeric: true }); }
