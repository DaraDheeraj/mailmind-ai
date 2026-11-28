"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Circle,
  Clock,
  Sparkles,
  Plus,
  Trash2,
  ExternalLink,
  Bell,
  BellOff,
  Check,
  X,
  AlertTriangle,
  Pencil,
  RefreshCw,
  Globe,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, PriorityBadge } from "@/components/ui/badge";
import { PRIORITY_LEVELS, type PriorityLevel } from "@/constants";
import { formatDateInTimezone, isItemOverdue } from "@/lib/utils/timezone";

export interface TaskItem {
  id: string;
  title: string;
  description: string | null;
  dueAt: string | null;
  timezone?: string;
  priority?: PriorityLevel;
  status: "suggested" | "pending" | "done" | "dismissed";
  isOverdue?: boolean;
  confidence: number | null;
  sourceEmail: {
    id: string;
    subject: string;
    from: string;
  } | null;
}

export interface DeadlineItem {
  id: string;
  title: string;
  dueAt: string;
  timezone?: string;
  originalPhrase: string;
  confidence: number;
  status: "candidate" | "confirmed" | "dismissed";
  reminderEnabled: boolean;
  isOverdue: boolean;
  sourceEmail: {
    id: string;
    subject: string;
    from: string;
  } | null;
}

export interface NotificationItem {
  id: string;
  kind: "deadline_upcoming" | "deadline_overdue" | "task_upcoming" | "task_overdue";
  title: string;
  message: string;
  emailId: string | null;
  taskId: string | null;
  deadlineId: string | null;
  dueAt: string;
  timezone: string;
  read: boolean;
  createdAt: string;
}

interface TaskManagerProps {
  initialTasks: TaskItem[];
  initialDeadlines: DeadlineItem[];
  initialNotifications?: NotificationItem[];
}

type TaskFilterTab = "all_active" | "overdue" | "pending" | "done";

export function TaskManager({
  initialTasks,
  initialDeadlines,
  initialNotifications = [],
}: TaskManagerProps) {
  const [activeTab, setActiveTab] = useState<"tasks" | "deadlines" | "notifications">("tasks");
  const [tasks, setTasks] = useState<TaskItem[]>(initialTasks);
  const [deadlines, setDeadlines] = useState<DeadlineItem[]>(initialDeadlines);
  const [notifications, setNotifications] = useState<NotificationItem[]>(initialNotifications);

  // Task filters
  const [taskFilter, setTaskFilter] = useState<TaskFilterTab>("all_active");
  const [priorityFilter, setPriorityFilter] = useState<string>("All");

  // New task form
  const [newTitle, setNewTitle] = useState("");
  const [newDue, setNewDue] = useState("");
  const [newPriority, setNewPriority] = useState<PriorityLevel>("Medium");
  const [userTimezone, setUserTimezone] = useState<string>("UTC");
  const [creating, setCreating] = useState(false);

  // Inline task editing
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDue, setEditDue] = useState("");
  const [editPriority, setEditPriority] = useState<PriorityLevel>("Medium");
  const [savingEdit, setSavingEdit] = useState(false);

  // Feedback / notifications state
  const [actionError, setActionError] = useState<string | null>(null);
  const [checkingReminders, setCheckingReminders] = useState(false);
  const [reminderFeedback, setReminderFeedback] = useState<string | null>(null);

  useEffect(() => {
    try {
      const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (detected) setUserTimezone(detected);
    } catch {
      // Keep UTC default
    }
  }, []);

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || creating) return;

    setCreating(true);
    setActionError(null);
    try {
      const res = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newTitle.trim(),
          dueAt: newDue ? new Date(newDue).toISOString() : undefined,
          priority: newPriority,
          timezone: userTimezone,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.error?.message || "Failed to create task");
      }

      const data = await res.json();
      setTasks((prev) => [data.task, ...prev]);
      setNewTitle("");
      setNewDue("");
      setNewPriority("Medium");
    } catch (err: any) {
      setActionError(err?.message || "Failed to create task.");
    } finally {
      setCreating(false);
    }
  };

  const handleUpdateTask = async (
    taskId: string,
    updates: {
      status?: "suggested" | "pending" | "done" | "dismissed";
      title?: string;
      dueAt?: string | null;
      priority?: PriorityLevel;
    }
  ) => {
    setActionError(null);
    try {
      const res = await fetch(`/api/tasks/${taskId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updates),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.error?.message || "Failed to update task");
      }

      const data = await res.json();
      setTasks((prev) =>
        prev.map((t) =>
          t.id === taskId
            ? {
                ...t,
                ...updates,
                isOverdue: data.task?.isOverdue ?? isItemOverdue(updates.dueAt ?? t.dueAt, updates.status ?? t.status),
              }
            : t
        )
      );
    } catch (err: any) {
      setActionError(err?.message || "Unable to update task.");
    }
  };

  const startEditTask = (task: TaskItem) => {
    setEditingId(task.id);
    setEditTitle(task.title);
    setEditPriority(task.priority ?? "Medium");
    if (task.dueAt) {
      const d = new Date(task.dueAt);
      setEditDue(isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 16));
    } else {
      setEditDue("");
    }
  };

  const handleSaveEdit = async (taskId: string) => {
    if (!editTitle.trim() || savingEdit) return;
    setSavingEdit(true);
    try {
      await handleUpdateTask(taskId, {
        title: editTitle.trim(),
        dueAt: editDue ? new Date(editDue).toISOString() : null,
        priority: editPriority,
      });
      setEditingId(null);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    setActionError(null);
    try {
      const res = await fetch(`/api/tasks/${taskId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete task");
      setTasks((prev) => prev.filter((t) => t.id !== taskId));
    } catch {
      setActionError("Unable to delete task.");
    }
  };

  const handleUpdateDeadline = async (
    deadlineId: string,
    updates: { status?: "confirmed" | "dismissed"; reminderEnabled?: boolean }
  ) => {
    setActionError(null);
    try {
      const res = await fetch(`/api/deadlines/${deadlineId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updates),
      });

      if (!res.ok) throw new Error("Failed to update deadline");

      setDeadlines((prev) =>
        prev.map((d) => (d.id === deadlineId ? { ...d, ...updates } : d))
      );
    } catch {
      setActionError("Unable to update deadline.");
    }
  };

  const handleCheckRemindersNow = async () => {
    if (checkingReminders) return;
    setCheckingReminders(true);
    setReminderFeedback(null);
    try {
      const res = await fetch("/api/notifications", { method: "POST" });
      if (!res.ok) throw new Error("Reminder check failed");
      const summary = await res.json();
      const listRes = await fetch("/api/notifications");
      if (listRes.ok) {
        const listData = await listRes.json();
        setNotifications(listData.notifications || []);
      }
      setReminderFeedback(
        summary.createdNotifications > 0
          ? `Created ${summary.createdNotifications} new reminder(s).`
          : "All upcoming and overdue reminders are already up to date."
      );
    } catch {
      setActionError("Failed to evaluate reminders.");
    } finally {
      setCheckingReminders(false);
    }
  };

  const handleMarkNotificationRead = async (id: string, read: boolean) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read } : n)));
    try {
      const res = await fetch(`/api/notifications/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ read }),
      });
      if (!res.ok) throw new Error("Failed");
    } catch {
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: !read } : n)));
    }
  };

  const handleMarkAllRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    try {
      await fetch("/api/notifications", { method: "PATCH" });
    } catch {
      // Ignore
    }
  };

  const handleDismissNotification = async (id: string) => {
    const prev = notifications;
    setNotifications((cur) => cur.filter((n) => n.id !== id));
    try {
      const res = await fetch(`/api/notifications/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed");
    } catch {
      setNotifications(prev);
    }
  };

  // Derived collections
  const suggestedTasks = useMemo(
    () => tasks.filter((t) => t.status === "suggested"),
    [tasks]
  );

  const pendingAll = useMemo(
    () => tasks.filter((t) => t.status === "pending"),
    [tasks]
  );

  const overdueTasks = useMemo(
    () => pendingAll.filter((t) => t.isOverdue || isItemOverdue(t.dueAt, t.status)),
    [pendingAll]
  );

  const onTrackPendingTasks = useMemo(
    () => pendingAll.filter((t) => !t.isOverdue && !isItemOverdue(t.dueAt, t.status)),
    [pendingAll]
  );

  const completedTasks = useMemo(
    () => tasks.filter((t) => t.status === "done"),
    [tasks]
  );

  const filteredPendingOrOverdue = useMemo(() => {
    const matchesPriority = (t: TaskItem) =>
      priorityFilter === "All" || (t.priority ?? "Medium") === priorityFilter;

    if (taskFilter === "overdue") return overdueTasks.filter(matchesPriority);
    if (taskFilter === "pending") return onTrackPendingTasks.filter(matchesPriority);
    if (taskFilter === "done") return completedTasks.filter(matchesPriority);
    return pendingAll.filter(matchesPriority);
  }, [taskFilter, priorityFilter, overdueTasks, onTrackPendingTasks, completedTasks, pendingAll]);

  const activeDeadlines = useMemo(
    () => deadlines.filter((d) => d.status !== "dismissed"),
    [deadlines]
  );
  const overdueDeadlines = useMemo(
    () => activeDeadlines.filter((d) => d.isOverdue),
    [activeDeadlines]
  );
  const upcomingDeadlines = useMemo(
    () => activeDeadlines.filter((d) => !d.isOverdue),
    [activeDeadlines]
  );

  const unreadNotifications = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => {
            setActiveTab("tasks");
            setTaskFilter("pending");
          }}
          className="text-left rounded-lg border border-line bg-surface p-3.5 hover:border-accent/40 transition-colors"
        >
          <p className="text-[11px] uppercase tracking-wider text-muted font-medium">Pending Tasks</p>
          <p className="text-2xl font-semibold text-ink mt-1">{pendingAll.length}</p>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab("tasks");
            setTaskFilter("overdue");
          }}
          className={`text-left rounded-lg border p-3.5 transition-colors ${
            overdueTasks.length > 0
              ? "border-signal/40 bg-signal/5 hover:border-signal"
              : "border-line bg-surface hover:border-accent/40"
          }`}
        >
          <p className="text-[11px] uppercase tracking-wider text-muted font-medium">Overdue</p>
          <p className={`text-2xl font-semibold mt-1 ${overdueTasks.length > 0 ? "text-signal" : "text-ink"}`}>
            {overdueTasks.length + overdueDeadlines.length}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab("tasks");
            setTaskFilter("done");
          }}
          className="text-left rounded-lg border border-line bg-surface p-3.5 hover:border-accent/40 transition-colors"
        >
          <p className="text-[11px] uppercase tracking-wider text-muted font-medium">Completed</p>
          <p className="text-2xl font-semibold text-accent mt-1">{completedTasks.length}</p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("notifications")}
          className="text-left rounded-lg border border-line bg-surface p-3.5 hover:border-accent/40 transition-colors"
        >
          <p className="text-[11px] uppercase tracking-wider text-muted font-medium">Unread Reminders</p>
          <p className="text-2xl font-semibold text-caution mt-1">{unreadNotifications}</p>
        </button>
      </div>

      {/* Error Alert */}
      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-signal/40 bg-signal/10 px-4 py-2.5 text-xs text-signal"
        >
          <span>{actionError}</span>
          <button onClick={() => setActionError(null)} aria-label="Dismiss error">
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {/* Tab Switcher */}
      <div className="flex flex-wrap border-b border-line gap-6">
        <button
          onClick={() => setActiveTab("tasks")}
          className={`pb-3 text-sm font-semibold transition-colors border-b-2 flex items-center gap-2 ${
            activeTab === "tasks"
              ? "border-accent text-accent"
              : "border-transparent text-muted hover:text-ink"
          }`}
        >
          <span>Tasks Dashboard</span>
          <span className="text-xs px-2 py-0.5 rounded-full bg-paper border border-line">
            {pendingAll.length + suggestedTasks.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab("deadlines")}
          className={`pb-3 text-sm font-semibold transition-colors border-b-2 flex items-center gap-2 ${
            activeTab === "deadlines"
              ? "border-accent text-accent"
              : "border-transparent text-muted hover:text-ink"
          }`}
        >
          <span>Deadlines &amp; Due Soon</span>
          <span className="text-xs px-2 py-0.5 rounded-full bg-paper border border-line">
            {activeDeadlines.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab("notifications")}
          className={`pb-3 text-sm font-semibold transition-colors border-b-2 flex items-center gap-2 ${
            activeTab === "notifications"
              ? "border-accent text-accent"
              : "border-transparent text-muted hover:text-ink"
          }`}
        >
          <span>Notifications</span>
          <span
            className={`text-xs px-2 py-0.5 rounded-full border ${
              unreadNotifications > 0
                ? "bg-caution/15 border-caution/40 text-caution"
                : "bg-paper border-line"
            }`}
          >
            {unreadNotifications}
          </span>
        </button>
      </div>

      {activeTab === "tasks" ? (
        <div className="space-y-6">
          {/* Create Manual Task Form */}
          <form
            onSubmit={handleCreateTask}
            className="flex flex-col lg:flex-row gap-3 bg-surface p-4 rounded-lg border border-line"
          >
            <input
              type="text"
              aria-label="New task title"
              placeholder="Add an actionable task..."
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              className="flex-1 bg-paper border border-line rounded-md px-3.5 py-2 text-sm text-ink placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-accent"
            />
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="datetime-local"
                aria-label="Due date and time"
                value={newDue}
                onChange={(e) => setNewDue(e.target.value)}
                className="bg-paper border border-line rounded-md px-3 py-2 text-xs text-ink focus:outline-none h-9"
              />
              <select
                aria-label="Task priority"
                value={newPriority}
                onChange={(e) => setNewPriority(e.target.value as PriorityLevel)}
                className="bg-paper border border-line rounded-md px-2.5 py-2 text-xs text-ink focus:outline-none h-9"
              >
                {PRIORITY_LEVELS.map((p) => (
                  <option key={p} value={p}>
                    {p} Priority
                  </option>
                ))}
              </select>
              <span
                className="inline-flex items-center gap-1 text-[11px] text-muted px-2"
                title="Local timezone"
              >
                <Globe className="size-3" /> {userTimezone}
              </span>
              <Button
                type="submit"
                variant="primary"
                disabled={creating || !newTitle.trim()}
                className="gap-1.5 text-xs h-9"
              >
                <Plus className="size-3.5" /> Add Task
              </Button>
            </div>
          </form>

          {/* AI Suggested Tasks Section */}
          {suggestedTasks.length > 0 && (
            <div className="space-y-3 rounded-lg border border-accent/30 bg-accent/5 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-accent">
                <Sparkles className="size-4" />
                <span>
                  Extracted by MailMind AI ({suggestedTasks.length} suggestions need confirmation)
                </span>
              </div>
              <div className="divide-y divide-line/60 rounded-md border border-line bg-surface">
                {suggestedTasks.map((task) => (
                  <div
                    key={task.id}
                    className="p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-medium text-ink">{task.title}</p>
                        {task.priority && <PriorityBadge priority={task.priority} />}
                      </div>
                      {task.sourceEmail && (
                        <div className="flex items-center gap-1.5 text-xs text-muted">
                          <span>From: {task.sourceEmail.subject}</span>
                          <Link
                            href={`/inbox/${task.sourceEmail.id}`}
                            className="text-accent hover:underline inline-flex items-center gap-0.5"
                          >
                            <span>Open Email</span> <ExternalLink className="size-2.5" />
                          </Link>
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => handleUpdateTask(task.id, { status: "pending" })}
                        className="gap-1 text-xs h-8"
                      >
                        <Check className="size-3" /> Confirm Task
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleUpdateTask(task.id, { status: "dismissed" })}
                        className="gap-1 text-xs h-8 text-muted hover:text-signal"
                      >
                        <X className="size-3" /> Dismiss
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Task Filter Controls (Pending, Overdue, Completed) & Priority Filter */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {(
                [
                  { id: "all_active", label: `All Active (${pendingAll.length})` },
                  { id: "overdue", label: `Overdue (${overdueTasks.length})` },
                  { id: "pending", label: `Pending (${onTrackPendingTasks.length})` },
                  { id: "done", label: `Completed (${completedTasks.length})` },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  onClick={() => setTaskFilter(pill.id)}
                  className={`px-3 py-1.5 rounded-full font-medium transition-colors ${
                    taskFilter === pill.id
                      ? pill.id === "overdue" && overdueTasks.length > 0
                        ? "bg-signal text-white"
                        : "bg-accent text-accent-ink"
                      : "bg-surface border border-line text-muted hover:text-ink"
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            <select
              aria-label="Filter tasks by priority"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="text-xs bg-surface border border-line rounded-md px-2.5 py-1.5 text-ink focus:outline-none"
            >
              <option value="All">All Priorities</option>
              {PRIORITY_LEVELS.map((p) => (
                <option key={p} value={p}>
                  {p} Priority
                </option>
              ))}
            </select>
          </div>

          {/* Filtered Task List */}
          <div className="space-y-3">
            {filteredPendingOrOverdue.length === 0 ? (
              <div className="rounded-lg border border-line bg-surface p-8 text-center text-xs text-muted">
                {taskFilter === "overdue"
                  ? "No overdue tasks. You are all caught up!"
                  : taskFilter === "done"
                  ? "No completed tasks yet."
                  : "No active tasks matching your filter."}
              </div>
            ) : (
              <div className="divide-y divide-line rounded-lg border border-line bg-surface">
                {filteredPendingOrOverdue.map((task) => {
                  const isEditing = editingId === task.id;
                  const taskOverdue = task.isOverdue || isItemOverdue(task.dueAt, task.status);

                  return (
                    <div
                      key={task.id}
                      className="p-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3 group"
                    >
                      <div className="flex items-start gap-3 flex-1 min-w-0">
                        <button
                          onClick={() =>
                            handleUpdateTask(task.id, {
                              status: task.status === "done" ? "pending" : "done",
                            })
                          }
                          aria-label={task.status === "done" ? "Reopen task" : "Mark task complete"}
                          className="mt-0.5 text-muted hover:text-accent transition-colors shrink-0"
                        >
                          {task.status === "done" ? (
                            <CheckCircle2 className="size-4 text-accent" />
                          ) : (
                            <Circle className="size-4" />
                          )}
                        </button>

                        {isEditing ? (
                          <div className="flex-1 space-y-2">
                            <input
                              type="text"
                              value={editTitle}
                              onChange={(e) => setEditTitle(e.target.value)}
                              className="w-full bg-paper border border-line rounded px-2.5 py-1.5 text-sm text-ink"
                            />
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="datetime-local"
                                value={editDue}
                                onChange={(e) => setEditDue(e.target.value)}
                                className="bg-paper border border-line rounded px-2 py-1 text-xs text-ink"
                              />
                              <select
                                value={editPriority}
                                onChange={(e) => setEditPriority(e.target.value as PriorityLevel)}
                                className="bg-paper border border-line rounded px-2 py-1 text-xs text-ink"
                              >
                                {PRIORITY_LEVELS.map((p) => (
                                  <option key={p} value={p}>
                                    {p}
                                  </option>
                                ))}
                              </select>
                              <Button
                                size="sm"
                                variant="primary"
                                onClick={() => handleSaveEdit(task.id)}
                                disabled={savingEdit}
                                className="h-7 text-xs"
                              >
                                Save
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setEditingId(null)}
                                className="h-7 text-xs"
                              >
                                Cancel
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p
                                className={`text-sm font-medium ${
                                  task.status === "done"
                                    ? "line-through text-muted"
                                    : "text-ink"
                                }`}
                              >
                                {task.title}
                              </p>
                              <PriorityBadge priority={task.priority ?? "Medium"} />
                              {taskOverdue && (
                                <Badge tone="signal" className="text-[10px] gap-1">
                                  <AlertTriangle className="size-2.5" /> Overdue
                                </Badge>
                              )}
                            </div>

                            {task.dueAt && (
                              <p
                                className={`text-xs flex items-center gap-1 ${
                                  taskOverdue ? "text-signal font-medium" : "text-caution"
                                }`}
                              >
                                <Clock className="size-3 shrink-0" />
                                Due {formatDateInTimezone(task.dueAt, task.timezone || userTimezone)}
                              </p>
                            )}

                            {task.sourceEmail && (
                              <div className="flex items-center gap-1.5 text-xs text-muted">
                                <span className="truncate">Email: {task.sourceEmail.subject}</span>
                                <Link
                                  href={`/inbox/${task.sourceEmail.id}`}
                                  className="text-accent hover:underline inline-flex items-center gap-0.5 shrink-0"
                                >
                                  <span>View</span> <ExternalLink className="size-2.5" />
                                </Link>
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {!isEditing && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={() => startEditTask(task)}
                            aria-label="Edit task"
                            className="p-1 text-muted hover:text-ink transition-colors"
                          >
                            <Pencil className="size-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeleteTask(task.id)}
                            aria-label="Delete task"
                            className="p-1 text-muted hover:text-signal transition-colors"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : activeTab === "deadlines" ? (
        /* Deadlines Tab */
        <div className="space-y-6">
          {activeDeadlines.length === 0 ? (
            <div className="rounded-lg border border-line bg-surface p-10 text-center text-sm text-muted">
              No upcoming or overdue deadlines detected in your emails.
            </div>
          ) : (
            <>
              {overdueDeadlines.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs uppercase font-semibold text-signal tracking-wider flex items-center gap-1.5">
                    <AlertTriangle className="size-3.5" /> Overdue Deadlines ({overdueDeadlines.length})
                  </h3>
                  <div className="divide-y divide-line rounded-lg border border-signal/40 bg-surface">
                    {overdueDeadlines.map((dl) => (
                      <DeadlineRow
                        key={dl.id}
                        dl={dl}
                        fallbackTimezone={userTimezone}
                        onUpdate={handleUpdateDeadline}
                      />
                    ))}
                  </div>
                </div>
              )}

              {upcomingDeadlines.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs uppercase font-semibold text-muted tracking-wider">
                    Upcoming Deadlines ({upcomingDeadlines.length})
                  </h3>
                  <div className="divide-y divide-line rounded-lg border border-line bg-surface">
                    {upcomingDeadlines.map((dl) => (
                      <DeadlineRow
                        key={dl.id}
                        dl={dl}
                        fallbackTimezone={userTimezone}
                        onUpdate={handleUpdateDeadline}
                      />
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        /* Notifications & Reminders Tab */
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-surface p-3.5 rounded-lg border border-line">
            <div className="text-xs text-muted">
              <span>
                Automated reminders dispatch hourly via Inngest for confirmed deadlines &amp; pending tasks due within 24h or overdue.
              </span>
              {reminderFeedback && (
                <span className="ml-2 text-accent font-medium">{reminderFeedback}</span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {unreadNotifications > 0 && (
                <Button size="sm" variant="ghost" onClick={handleMarkAllRead} className="text-xs h-8">
                  Mark All Read
                </Button>
              )}
              <Button
                size="sm"
                variant="secondary"
                onClick={handleCheckRemindersNow}
                disabled={checkingReminders}
                className="text-xs h-8 gap-1.5"
              >
                <RefreshCw className={`size-3 ${checkingReminders ? "animate-spin" : ""}`} />
                {checkingReminders ? "Checking..." : "Check Reminders Now"}
              </Button>
            </div>
          </div>

          {notifications.length === 0 ? (
            <div className="rounded-lg border border-line bg-surface p-10 text-center space-y-2">
              <Bell className="mx-auto size-8 text-muted opacity-50" />
              <p className="text-sm font-medium text-ink">No reminder notifications yet</p>
              <p className="text-xs text-muted">
                Confirm deadlines with reminders enabled or add due dates to tasks to receive alerts.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-line rounded-lg border border-line bg-surface">
              {notifications.map((n) => (
                <div
                  key={n.id}
                  className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    !n.read ? "bg-accent/5" : ""
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {!n.read && <span className="size-2 rounded-full bg-accent shrink-0" />}
                      <p className="text-sm font-semibold text-ink">{n.title}</p>
                      <Badge
                        tone={n.kind.includes("overdue") ? "signal" : "caution"}
                        className="text-[10px]"
                      >
                        {n.kind.includes("overdue") ? "Overdue" : "Due Soon"}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted">{n.message}</p>
                    {n.emailId && (
                      <Link
                        href={`/inbox/${n.emailId}`}
                        className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
                      >
                        <span>Open Source Email</span> <ExternalLink className="size-3" />
                      </Link>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleMarkNotificationRead(n.id, !n.read)}
                      className="text-xs h-7 px-2"
                    >
                      {n.read ? "Mark unread" : "Mark read"}
                    </Button>
                    <button
                      onClick={() => handleDismissNotification(n.id)}
                      aria-label="Dismiss notification"
                      className="p-1 text-muted hover:text-signal"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function DeadlineRow({
  dl,
  fallbackTimezone,
  onUpdate,
}: {
  dl: DeadlineItem;
  fallbackTimezone: string;
  onUpdate: (id: string, updates: { status?: "confirmed" | "dismissed"; reminderEnabled?: boolean }) => void;
}) {
  return (
    <div className="p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="text-sm font-semibold text-ink">{dl.title}</h4>
          {dl.isOverdue ? (
            <Badge tone="signal" className="text-[10px] gap-1">
              <AlertTriangle className="size-3" /> Overdue
            </Badge>
          ) : (
            <Badge tone="caution" className="text-[10px]">
              Due {formatDateInTimezone(dl.dueAt, dl.timezone || fallbackTimezone)}
            </Badge>
          )}
          {dl.status === "candidate" && (
            <Badge tone="neutral" className="text-[10px]">
              Needs Confirmation
            </Badge>
          )}
        </div>
        <p className="text-xs text-muted">
          Source phrase: &ldquo;{dl.originalPhrase}&rdquo; •{" "}
          {formatDateInTimezone(dl.dueAt, dl.timezone || fallbackTimezone)}
        </p>
        {dl.sourceEmail && (
          <div className="text-xs text-muted flex items-center gap-1.5">
            <span>From email: {dl.sourceEmail.subject}</span>
            <Link
              href={`/inbox/${dl.sourceEmail.id}`}
              className="text-accent hover:underline inline-flex items-center gap-0.5"
            >
              <span>Open</span> <ExternalLink className="size-2.5" />
            </Link>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {dl.status === "candidate" ? (
          <Button
            size="sm"
            variant="primary"
            onClick={() => onUpdate(dl.id, { status: "confirmed", reminderEnabled: true })}
            className="text-xs h-8 gap-1"
          >
            <Check className="size-3" /> Confirm &amp; Remind
          </Button>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onUpdate(dl.id, { reminderEnabled: !dl.reminderEnabled })}
            className="text-xs h-8 gap-1.5"
          >
            {dl.reminderEnabled ? (
              <>
                <Bell className="size-3 text-accent" /> Reminder Active
              </>
            ) : (
              <>
                <BellOff className="size-3 text-muted" /> Reminder Off
              </>
            )}
          </Button>
        )}

        <Button
          size="sm"
          variant="ghost"
          onClick={() => onUpdate(dl.id, { status: "dismissed" })}
          className="text-xs h-8 text-muted hover:text-signal"
        >
          Dismiss
        </Button>
      </div>
    </div>
  );
}
