"use client";
import { useEffect, useState } from "react";
import { getUsers, getBattles, getCustomCharacters, saveCustomCharacters, getCustomUniverses, saveCustomUniverses, allCharacters, isAdmin, setAdmin, computeStats, useBrowserValue, type User, type BattleRecord } from "@/lib/store";
import { UNIVERSES, type Character } from "@/lib/data";
import { priceOfStats } from "@/lib/rating";
import { useAuth } from "@/lib/auth";
import { fetchAllProfiles, fetchRecentBattles, fetchDbCharacters, upsertDbCharacter, deleteDbCharacter, upsertDbUniverse, deleteDbUniverse, type DbProfile } from "@/lib/supabase";
import { z } from "zod";

const charSchema = z.object({ name: z.string().min(2), universe: z.string().min(1), form: z.string().min(1), attack: z.number().min(0).max(100), speed: z.number().min(0).max(100), durability: z.number().min(0).max(100), abilities: z.number().min(0).max(100), intelligence: z.number().min(0).max(100), experience: z.number().min(0).max(100) });

export default function AdminPage() {
  const { user: authUser, loading, mode } = useAuth();
  const localAdmin: boolean = useBrowserValue("admin-flag", () => isAdmin(), false);
  const users: User[] = useBrowserValue("admin-users", () => getUsers(), []);
  const battles = useBrowserValue("battles", () => getBattles(), []);
  const custom: Character[] = useBrowserValue("custom-chars", () => getCustomCharacters(), []);
  const customU = useBrowserValue("custom-universes", () => getCustomUniverses(), []);
  // Supabase-mode data (DB is the source of truth there).
  const [sbProfiles, setSbProfiles] = useState<DbProfile[]>([]);
  const [sbBattles, setSbBattles] = useState<BattleRecord[]>([]);
  const [sbChars, setSbChars] = useState<Character[]>([]);
  const [sbLoaded, setSbLoaded] = useState(false);
  const [form, setForm] = useState({ name: "", universe: "naruto", form: "Base", attack: 80, speed: 80, durability: 80, abilities: 80, intelligence: 80, experience: 80, abilitiesList: "", desc: "" });
  const [err, setErr] = useState(""); const [msg, setMsg] = useState("");
  const [newUniverse, setNewUniverse] = useState({ name: "", tagline: "" });
  const [editingId, setEditingId] = useState<string | null>(null);

  const admin = mode === "supabase" ? Boolean(authUser?.isAdmin) : localAdmin;
  useEffect(() => {
    if (mode !== "supabase" || !authUser?.isAdmin) return;
    let cancelled = false;
    (async () => {
      const [p, b, c] = await Promise.all([fetchAllProfiles(), fetchRecentBattles(), fetchDbCharacters()]);
      if (!cancelled) { setSbProfiles(p); setSbBattles(b); setSbChars(c); setSbLoaded(true); }
    })();
    return () => { cancelled = true; };
  }, [mode, authUser?.isAdmin]);

  if (loading) return <p className="text-center py-20 text-muted">Loading…</p>;
  if (!admin) return (
    <div className="mx-auto max-w-2xl px-4 py-16 text-center">
      <h1 className="text-3xl font-black">Admin <span className="gradient-text">Panel</span></h1>
      {mode === "supabase" ? (
        <>
          <p className="text-muted mt-3 text-sm">Admin access is restricted to users with <span className="font-mono">profiles.is_admin = true</span> in the database. Your account does not have the admin role. Ask an existing admin to promote you from the Supabase dashboard (SQL: <span className="font-mono">update profiles set is_admin = true where id = the user uuid</span>).</p>
          <p className="text-muted mt-2 text-sm">Signed in as <b className="text-white">{authUser?.username || "nobody"}</b>.</p>
        </>
      ) : (
        <>
          <p className="text-muted mt-3 text-sm">Admin access is restricted. In local mode there are no server roles yet — enabling local admin is a demo switch only. In production, access is enforced by Supabase RLS + an admin role (see supabase/migrations).</p>
          <button onClick={() => { setAdmin(true); }} className="gradient-bg rounded-lg px-6 py-3 font-bold mt-6">Enable local admin (demo)</button>
        </>
      )}
    </div>
  );

  const stats = computeStats();
  const shownUsers = mode === "supabase" ? sbProfiles.length : users.length;
  const shownBattles: BattleRecord[] = mode === "supabase" ? sbBattles : battles;
  const shownChars = mode === "supabase" ? sbChars.length : allCharacters().length;
  const totalXp = mode === "supabase" ? null : stats.reduce((a, s) => a + s.xp, 0);

  const addCharacter = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = charSchema.safeParse({ ...form, attack: Number(form.attack), speed: Number(form.speed), durability: Number(form.durability), abilities: Number(form.abilities), intelligence: Number(form.intelligence), experience: Number(form.experience) });
    if (!parsed.success) { setErr(parsed.error.issues[0].message); return; }
    const name = form.name.trim();
    const dupe = allCharacters().some((x) => x.id !== editingId && x.name.toLowerCase() === name.toLowerCase() && x.form.toLowerCase() === form.form.trim().toLowerCase());
    if (dupe) { setErr(`A character named "${name}" (${form.form.trim()}) already exists in the draft pool.`); return; }
    const stats = { attack: parsed.data.attack, speed: parsed.data.speed, durability: parsed.data.durability, abilities: parsed.data.abilities, intelligence: parsed.data.intelligence, experience: parsed.data.experience };
    const c: Character = { id: editingId || `custom-${Date.now().toString(36)}`, name, universe: form.universe, form: form.form.trim(), description: form.desc.trim() || "Custom character added by an admin.", stats, price: priceOfStats(stats), abilities: form.abilitiesList.split(",").map((s) => s.trim()).filter(Boolean), strengths: ["Admin-added"], weaknesses: ["Untested in drafts"] };
    if (mode === "supabase") {
      const res = await upsertDbCharacter(c);
      if (!res.ok) { setErr(res.error || "Could not save the character to Supabase."); return; }
      setSbChars(await fetchDbCharacters());
    } else {
      const next = editingId ? custom.map((x) => (x.id === editingId ? c : x)) : [...custom, c];
      saveCustomCharacters(next);
    }
    setMsg(editingId ? `Updated ${c.name}.` : `Added ${c.name} to the draft pool.`); setErr(""); setEditingId(null); setForm({ ...form, name: "", abilitiesList: "", desc: "" });
  };
  const addUniverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUniverse.name.trim()) return;
    const id = `custom-${newUniverse.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
    if ([...UNIVERSES, ...customU].some((x) => x.id === id || x.name.toLowerCase() === newUniverse.name.trim().toLowerCase())) { setErr(`Universe "${newUniverse.name.trim()}" already exists.`); return; }
    if (mode === "supabase") {
      const res = await upsertDbUniverse(id, newUniverse.name.trim(), newUniverse.tagline.trim() || "Admin-added universe.");
      if (!res.ok) { setErr(res.error || "Could not save the universe to Supabase."); return; }
    } else {
      const u = { id, name: newUniverse.name.trim(), color: "#f2a0bc", tagline: newUniverse.tagline.trim() || "Admin-added universe." };
      saveCustomUniverses([...customU, u]);
    }
    setNewUniverse({ name: "", tagline: "" }); setMsg(`Added universe ${newUniverse.name.trim()}.`); setErr("");
  };
  const deleteCharacter = async (id: string) => {
    if (mode === "supabase") {
      if (!(await deleteDbCharacter(id))) { setErr("Could not delete the character from Supabase."); return; }
      setSbChars(await fetchDbCharacters());
    } else {
      saveCustomCharacters(custom.filter((x) => x.id !== id));
    }
    setMsg("Character removed from the draft pool."); if (editingId === id) setEditingId(null);
  };
  const deleteUniverse = async (id: string) => {
    if (allCharacters().some((x) => x.universe === id)) { setErr("Cannot delete a universe that still has characters in the draft pool."); return; }
    if (mode === "supabase") {
      if (!(await deleteDbUniverse(id))) { setErr("Could not delete the universe from Supabase."); return; }
    } else {
      saveCustomUniverses(customU.filter((x) => x.id !== id));
    }
    setMsg("Universe removed."); setErr("");
  };
  const editCharacter = (c: Character) => {
    setEditingId(c.id);
    setForm({ name: c.name, universe: c.universe, form: c.form, attack: c.stats.attack, speed: c.stats.speed, durability: c.stats.durability, abilities: c.stats.abilities, intelligence: c.stats.intelligence, experience: c.stats.experience, abilitiesList: c.abilities.join(", "), desc: c.description });
    setMsg(`Editing ${c.name} — save to apply the updated ratings.`); setErr("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const field = "w-full mt-1 bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm";
  const num = (k: keyof typeof form) => ({ type: "number", min: 0, max: 100, value: form[k] as number, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: Number(e.target.value) }) });
  const customList: Character[] = mode === "supabase" ? sbChars : custom;
  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <div className="flex justify-between items-center"><h1 className="text-3xl font-black">Admin <span className="gradient-text">Panel</span></h1>{mode === "local" && <button onClick={() => { setAdmin(false); }} className="glass rounded-lg px-4 py-2 text-sm font-bold">Disable local admin</button>}</div>
      <p className="text-muted text-sm mt-2">{mode === "supabase" ? "Supabase admin — changes write to the database and are enforced by RLS (profiles.is_admin). " : "Local demo admin. Changes apply to this browser only until Supabase is connected."}{mode === "supabase" && !sbLoaded ? "Loading database data…" : ""}</p>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-6">
        {[["Users", shownUsers], ["Battles", shownBattles.length], ["Characters", shownChars], ["Total XP awarded", totalXp === null ? "— (see leaderboard)" : totalXp]].map(([l, v]) => <div key={l} className="glass rounded-2xl p-4"><div className="text-2xl font-black">{v}</div><div className="text-xs text-muted">{l}</div></div>)}
      </div>
      <div className="grid md:grid-cols-2 gap-4 mt-6">
        <form onSubmit={addCharacter} className="glass rounded-2xl p-6 space-y-3">
          <h2 className="font-black">Add Character</h2>
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={field} placeholder="Character name" />
          <div className="grid grid-cols-2 gap-3">
            <select value={form.universe} onChange={(e) => setForm({ ...form, universe: e.target.value })} className={field}>{[...UNIVERSES, ...customU].map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
            <input value={form.form} onChange={(e) => setForm({ ...form, form: e.target.value })} className={field} placeholder="Form (Base/Awakened/Final)" />
          </div>
          <div className="grid grid-cols-3 gap-3">
            {(["attack", "speed", "durability", "abilities", "intelligence", "experience"] as const).map((k) => <label key={k} className="text-xs text-muted capitalize">{k}<input {...num(k)} className={field} /></label>)}
          </div>
          <input value={form.abilitiesList} onChange={(e) => setForm({ ...form, abilitiesList: e.target.value })} className={field} placeholder="Abilities, comma-separated" />
          <input value={form.desc} onChange={(e) => setForm({ ...form, desc: e.target.value })} className={field} placeholder="Description" />
          {err && <p className="text-sm text-[#fecaca]">{err}</p>}{msg && <p className="text-sm text-[#86efac]">{msg}</p>}
          <button className="w-full gradient-bg rounded-lg py-2.5 font-bold">{editingId ? "SAVE CHANGES" : "ADD CHARACTER"}</button>
          {editingId && <button type="button" onClick={() => { setEditingId(null); setForm({ ...form, name: "", abilitiesList: "", desc: "" }); }} className="w-full glass rounded-lg py-2 text-sm font-bold">Cancel edit</button>}
          {customList.length > 0 && <div className="text-xs text-muted space-y-1">Characters in the database:{customList.slice(0, 20).map((c) => <div key={c.id} className="flex justify-between bg-white/5 rounded-lg px-3 py-1.5 mt-1"><span>{c.name} ({c.form})</span><span><button type="button" onClick={() => editCharacter(c)} className="text-accent font-bold mr-3">Edit</button><button type="button" onClick={() => deleteCharacter(c.id)} className="text-[#fecaca] font-bold">Delete</button></span></div>)}</div>}
        </form>
        <div className="space-y-4">
          <form onSubmit={addUniverse} className="glass rounded-2xl p-6 space-y-3">
            <h2 className="font-black">Add Universe</h2>
            <input value={newUniverse.name} onChange={(e) => setNewUniverse({ ...newUniverse, name: e.target.value })} className={field} placeholder="Universe name" />
            <input value={newUniverse.tagline} onChange={(e) => setNewUniverse({ ...newUniverse, tagline: e.target.value })} className={field} placeholder="Tagline" />
            <button className="w-full gradient-bg rounded-lg py-2.5 font-bold">ADD UNIVERSE</button>
            {err && <p className="text-sm text-[#fecaca]">{err}</p>}
            {customU.length > 0 && mode === "local" && <div className="text-xs text-muted space-y-1">Custom universes:{customU.map((u) => <div key={u.id} className="flex justify-between bg-white/5 rounded-lg px-3 py-1.5 mt-1"><span>{u.name}</span><button type="button" onClick={() => deleteUniverse(u.id)} className="text-[#fecaca] font-bold">Delete</button></div>)}</div>}
          </form>
          <div className="glass rounded-2xl p-6">
            <h2 className="font-black">Users</h2>
            {mode === "supabase" ? (
              sbProfiles.length === 0 ? <p className="text-sm text-muted mt-2">No users yet.</p> : <div className="space-y-1 mt-2 text-sm">{sbProfiles.slice(0, 10).map((u) => <div key={u.id} className="flex justify-between bg-white/5 rounded-lg px-3 py-2"><span>{u.username}{u.is_admin ? " · admin" : ""}</span><span className="text-muted">{u.id.slice(0, 8)}…</span></div>)}</div>
            ) : (
              users.length === 0 ? <p className="text-sm text-muted mt-2">No local users yet.</p> : <div className="space-y-1 mt-2 text-sm">{users.map((u) => <div key={u.id} className="flex justify-between bg-white/5 rounded-lg px-3 py-2"><span>{u.username}</span><span className="text-muted">{u.email}</span></div>)}</div>
            )}
            <h2 className="font-black mt-5">Recent Battles</h2>
            {shownBattles.length === 0 ? <p className="text-sm text-muted mt-2">No battles yet.</p> : <div className="space-y-1 mt-2 text-sm">{shownBattles.slice(0, 5).map((b) => <div key={b.id} className="bg-white/5 rounded-lg px-3 py-2">{b.teamA.name} vs {b.teamB.name} — {b.winner === "D" ? <>drew {b.aPoints}–{b.bPoints}</> : <>Team {b.winner} won {b.aPoints}–{b.bPoints}</>}</div>)}</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
