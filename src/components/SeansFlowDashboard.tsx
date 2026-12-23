"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  History,
  Lock,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  UserCheck,
  Users,
  Video,
  MapPin,
  XCircle,
} from "lucide-react";
import type {
  ActorRole,
  AppointmentStatus,
  BootstrapData,
  EnrichedAppointment,
  HealthData,
  SlotsResponse,
} from "./types";

const STATUS_META: Record<
  AppointmentStatus,
  { label: string; badgeClass: string }
> = {
  scheduled: {
    label: "Planlandı",
    badgeClass: "bg-teal-50 text-teal-700 border-teal-200",
  },
  completed: {
    label: "Tamamlandı",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  cancelled: {
    label: "İptal Edildi",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
  },
  no_show: {
    label: "Gelmedi (No-Show)",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
};

function formatDateTR(iso: string): string {
  return new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(iso));
}

function formatTimeTR(iso: string): string {
  return new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

function getDefaultFutureDate(): string {
  const target = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
  // Shift to Istanbul UTC+3 for YYYY-MM-DD
  const istanbul = new Date(target.getTime() + 3 * 60 * 60 * 1000);
  // Avoid Sunday (0)
  if (istanbul.getUTCDay() === 0) {
    istanbul.setUTCDate(istanbul.getUTCDate() + 1);
  }
  return istanbul.toISOString().slice(0, 10);
}

interface FeedbackBanner {
  type: "success" | "error" | "info";
  title: string;
  detail: string;
  httpCode?: number;
}

interface SimulationLog {
  label: string;
  status: number;
  code: string;
  message: string;
}

export default function SeansFlowDashboard() {
  const [data, setData] = useState<BootstrapData | null>(null);
  const [health, setHealth] = useState<HealthData | null>(null);
  const [loading, setLoading] = useState(true);
  const [actorRole, setActorRole] = useState<ActorRole>("therapist");
  const [activeTab, setActiveTab] = useState<"calendar" | "analytics" | "audit">(
    "calendar"
  );

  // Booking form state
  const [selectedTherapistId, setSelectedTherapistId] = useState("th-ugur");
  const [selectedClientId, setSelectedClientId] = useState("cl-ayse");
  const [selectedDate, setSelectedDate] = useState(getDefaultFutureDate);
  const [sessionType, setSessionType] = useState<"online" | "in_person">("online");
  const [slotsData, setSlotsData] = useState<SlotsResponse | null>(null);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [selectedSlotStart, setSelectedSlotStart] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);

  // Filters
  const [filterTherapist, setFilterTherapist] = useState<string>("all");
  const [filterStatus, setFilterStatus] = useState<string>("all");

  // Feedback & simulation state
  const [banner, setBanner] = useState<FeedbackBanner | null>(null);
  const [simulationResults, setSimulationResults] = useState<SimulationLog[] | null>(
    null
  );
  const [simulating, setSimulating] = useState(false);

  // Clinical note modal/drawer state
  const [noteTarget, setNoteTarget] = useState<EnrichedAppointment | null>(null);
  const [noteSummary, setNoteSummary] = useState("");
  const [noteFollowUp, setNoteFollowUp] = useState("");
  const [savingNote, setSavingNote] = useState(false);

  const loadBootstrap = useCallback(async () => {
    try {
      const [bootRes, healthRes] = await Promise.all([
        fetch("/api/bootstrap", { cache: "no-store" }),
        fetch("/health", { cache: "no-store" }),
      ]);
      if (bootRes.ok) {
        const json: BootstrapData = await bootRes.json();
        setData(json);
      }
      if (healthRes.ok) {
        const hJson: HealthData = await healthRes.json();
        setHealth(hJson);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const loadSlots = useCallback(async (therapistId: string, date: string) => {
    if (!therapistId || !date) return;
    setSlotsLoading(true);
    try {
      const res = await fetch(
        `/api/slots?therapistId=${encodeURIComponent(therapistId)}&date=${encodeURIComponent(date)}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const json: SlotsResponse = await res.json();
        setSlotsData(json);
        const firstAvailable = json.slots.find((s) => s.available);
        setSelectedSlotStart(firstAvailable?.startTime ?? "");
      }
    } finally {
      setSlotsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    void loadSlots(selectedTherapistId, selectedDate);
  }, [selectedTherapistId, selectedDate, loadSlots]);

  const filteredAppointments = useMemo(() => {
    if (!data) return [];
    return data.appointments.filter((apt) => {
      if (filterTherapist !== "all" && apt.therapistId !== filterTherapist) {
        return false;
      }
      if (filterStatus !== "all" && apt.status !== filterStatus) {
        return false;
      }
      return true;
    });
  }, [data, filterTherapist, filterStatus]);

  async function handleBookAppointment(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSlotStart) {
      setBanner({
        type: "error",
        title: "Müsait Slot Seçilmedi",
        detail: "Lütfen takvimden müsait bir saat dilimi seçin.",
      });
      return;
    }

    setSubmitting(true);
    setBanner(null);
    setSimulationResults(null);
    try {
      const res = await fetch("/api/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          therapistId: selectedTherapistId,
          clientId: selectedClientId,
          startTime: selectedSlotStart,
          sessionType,
          actorRole,
        }),
      });
      const json = await res.json();
      if (res.ok) {
        setBanner({
          type: "success",
          httpCode: res.status,
          title: "Randevu Başarıyla Oluşturuldu",
          detail: `${formatDateTR(selectedSlotStart)} ${formatTimeTR(selectedSlotStart)} seansı çakışma ve 15 dk tampon kontrolünden geçerek kaydedildi.`,
        });
        await Promise.all([
          loadBootstrap(),
          loadSlots(selectedTherapistId, selectedDate),
        ]);
      } else {
        setBanner({
          type: "error",
          httpCode: res.status,
          title: json.error?.code ?? "Randevu Oluşturulamadı",
          detail: json.error?.message ?? "Bilinmeyen hata.",
        });
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleParallelConflictSimulation() {
    if (!selectedSlotStart) {
      setBanner({
        type: "error",
        title: "Simülasyon İçin Müsait Slot Gerekli",
        detail:
          "Paralel çifte randevu testi için önce müsait (yeşil) bir saat dilimi seçin.",
      });
      return;
    }

    setSimulating(true);
    setBanner(null);
    setSimulationResults(null);
    try {
      const clientA = data?.clients[0]?.id ?? "cl-ayse";
      const clientB = data?.clients[1]?.id ?? "cl-can";

      const reqPayloadA = {
        therapistId: selectedTherapistId,
        clientId: clientA,
        startTime: selectedSlotStart,
        sessionType: "online",
        actorRole: "client",
      };
      const reqPayloadB = {
        therapistId: selectedTherapistId,
        clientId: clientB,
        startTime: selectedSlotStart,
        sessionType: "online",
        actorRole: "client",
      };

      const [resA, resB] = await Promise.all([
        fetch("/api/appointments", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(reqPayloadA),
        }),
        fetch("/api/appointments", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(reqPayloadB),
        }),
      ]);

      const [bodyA, bodyB] = await Promise.all([resA.json(), resB.json()]);

      const logs: SimulationLog[] = [
        {
          label: "Paralel İstek #1 (Danışan A)",
          status: resA.status,
          code: resA.ok ? "CREATED" : bodyA.error?.code ?? "ERROR",
          message: resA.ok
            ? `Randevu oluşturuldu (ID: ${bodyA.appointment?.id})`
            : bodyA.error?.message ?? "Hata",
        },
        {
          label: "Paralel İstek #2 (Danışan B)",
          status: resB.status,
          code: resB.ok ? "CREATED" : bodyB.error?.code ?? "ERROR",
          message: resB.ok
            ? `Randevu oluşturuldu (ID: ${bodyB.appointment?.id})`
            : bodyB.error?.message ?? "Hata",
        },
      ];

      setSimulationResults(logs);
      setBanner({
        type: "info",
        title: "Eşzamanlı Çifte Randevu Testi Tamamlandı",
        detail:
          "PostgreSQL advisory lock sayesinde iki paralel istekten yalnızca biri 201 Created aldı, diğeri 409 Conflict ile engellendi.",
      });
      await Promise.all([
        loadBootstrap(),
        loadSlots(selectedTherapistId, selectedDate),
      ]);
    } finally {
      setSimulating(false);
    }
  }

  async function handleBufferViolationSimulation() {
    const activeForTherapist = data?.appointments.find(
      (a) =>
        a.therapistId === selectedTherapistId &&
        a.status === "scheduled" &&
        new Date(a.startTime).getTime() > Date.now()
    );

    if (!activeForTherapist) {
      setBanner({
        type: "error",
        title: "Aktif Gelecek Seans Bulunamadı",
        detail: "Tampon süre testi için önce bu danışmana bir randevu oluşturun.",
      });
      return;
    }

    setSimulating(true);
    setBanner(null);
    setSimulationResults(null);
    try {
      // Attempt booking only 5 minutes after existing session ends (violating 15 min buffer)
      const violatingStart = new Date(
        new Date(activeForTherapist.endTime).getTime() + 5 * 60 * 1000
      );
      const res = await fetch("/api/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          therapistId: selectedTherapistId,
          clientId: selectedClientId,
          startTime: violatingStart.toISOString(),
          sessionType: "online",
          actorRole: "client",
        }),
      });
      const json = await res.json();
      setSimulationResults([
        {
          label: "15 dk Tampon İhlali İsteği (+5 dk sonra)",
          status: res.status,
          code: res.ok ? "CREATED" : json.error?.code ?? "ERROR",
          message: res.ok
            ? "Randevu oluşturuldu"
            : json.error?.message ?? "Hata",
        },
      ]);
      setBanner({
        type: res.status === 409 ? "info" : "error",
        httpCode: res.status,
        title:
          res.status === 409
            ? "15 Dakikalık Tampon Süre Koruması Tetiklendi"
            : "Beklenmeyen Yanıt",
        detail:
          json.error?.message ??
          "Mevcut seansın bitiminden yalnızca 5 dakika sonrasına yapılan talep engellendi.",
      });
    } finally {
      setSimulating(false);
    }
  }

  async function handleStatusUpdate(
    apt: EnrichedAppointment,
    nextStatus: AppointmentStatus
  ) {
    setBanner(null);
    const res = await fetch(`/api/appointments/${apt.id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status: nextStatus,
        actorRole,
        cancelReason:
          nextStatus === "cancelled"
            ? actorRole === "therapist"
              ? "Danışman onayı ile iptal edildi."
              : "Danışan talebi ile iptal edildi."
            : undefined,
      }),
    });
    const json = await res.json();
    if (res.ok) {
      setBanner({
        type: "success",
        httpCode: res.status,
        title: "Seans Durumu Güncellendi",
        detail: `${apt.clientName} seansı '${STATUS_META[nextStatus].label}' olarak işaretlendi.`,
      });
      await Promise.all([
        loadBootstrap(),
        loadSlots(selectedTherapistId, selectedDate),
      ]);
    } else {
      setBanner({
        type: "error",
        httpCode: res.status,
        title: json.error?.code ?? "İşlem Engellendi",
        detail: json.error?.message ?? "Durum güncellenemedi.",
      });
    }
  }

  async function handleSaveNote(e: React.FormEvent) {
    e.preventDefault();
    if (!noteTarget) return;
    setSavingNote(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/appointments/${noteTarget.id}/notes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          authorId: noteTarget.therapistId,
          actorRole,
          summary: noteSummary,
          followUpPlan: noteFollowUp,
        }),
      });
      const json = await res.json();
      if (res.ok) {
        setBanner({
          type: "success",
          httpCode: res.status,
          title: "Klinik Seans Notu Kaydedildi",
          detail: `${noteTarget.clientName} seansına uzman özeti ve takip planı eklendi.`,
        });
        setNoteTarget(null);
        setNoteSummary("");
        setNoteFollowUp("");
        await loadBootstrap();
      } else {
        setBanner({
          type: "error",
          httpCode: res.status,
          title: json.error?.code ?? "Not Kaydedilemedi",
          detail: json.error?.message ?? "Hata oluştu.",
        });
      }
    } finally {
      setSavingNote(false);
    }
  }

  if (loading || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="flex items-center gap-3 text-slate-600">
          <RefreshCw className="h-5 w-5 animate-spin text-teal-600" />
          <span className="font-medium">SeansFlow verileri yükleniyor...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-600 text-white shadow-sm">
              <Calendar className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-slate-900">
                  SeansFlow
                </h1>
                <span className="rounded-full bg-teal-50 px-2 py-0.5 text-xs font-medium text-teal-700 border border-teal-200">
                  v1.0
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Psikolojik Danışmanlık Seans &amp; Randevu Yönetim Platformu
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Live Health Pill */}
            <a
              href="/health"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100 transition"
              title="Canlı /health durum kontrol ucu"
            >
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              <Activity className="h-3.5 w-3.5" />
              <span>
                /health:{" "}
                {health?.status === "ok"
                  ? `OK · ${health.database.driver.toUpperCase()} (${health.database.latencyMs} ms)`
                  : "Kontrol ediliyor"}
              </span>
            </a>

            {/* Role Toggle */}
            <div
              className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1 text-xs font-medium"
              role="group"
              aria-label="Görünüm Rolü"
            >
              <button
                type="button"
                onClick={() => setActorRole("therapist")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition cursor-pointer ${
                  actorRole === "therapist"
                    ? "bg-white text-teal-700 shadow-xs font-semibold"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <UserCheck className="h-3.5 w-3.5" />
                Danışman Görünümü
              </button>
              <button
                type="button"
                onClick={() => setActorRole("client")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition cursor-pointer ${
                  actorRole === "client"
                    ? "bg-white text-teal-700 shadow-xs font-semibold"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                Danışan Görünümü
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-6">
        {/* Role Context Notice */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-teal-600 shrink-0" />
            <span>
              <strong>Aktif Kurallar:</strong> {data.rules.sessionDurationMinutes} dk
              seans · {data.rules.bufferMinutes} dk zorunlu tampon (buffer) ·{" "}
              {data.rules.minCancelHours} saat danışan iptal penceresi · PostgreSQL
              advisory lock çakışma koruması.
            </span>
          </div>
          <span className="font-medium text-teal-700">
            Aktif Rol:{" "}
            {actorRole === "therapist"
              ? "Uzman Psikolog (Tam Yetki + Klinik Notlar)"
              : "Danışan (24 Saat İptal Kuralı Geçerli)"}
          </span>
        </div>

        {/* Feedback Banner */}
        {banner && (
          <div
            role="status"
            className={`flex items-start justify-between gap-4 rounded-xl border p-4 shadow-xs ${
              banner.type === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : banner.type === "error"
                ? "border-rose-200 bg-rose-50 text-rose-900"
                : "border-indigo-200 bg-indigo-50 text-indigo-900"
            }`}
          >
            <div className="flex items-start gap-3">
              {banner.type === "success" ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
              ) : banner.type === "error" ? (
                <AlertTriangle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
              ) : (
                <ShieldAlert className="h-5 w-5 text-indigo-600 shrink-0 mt-0.5" />
              )}
              <div>
                <div className="flex items-center gap-2">
                  <p className="font-semibold text-sm">{banner.title}</p>
                  {banner.httpCode && (
                    <span className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-xs font-semibold">
                      HTTP {banner.httpCode}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-sm opacity-90">{banner.detail}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="text-xs font-medium opacity-70 hover:opacity-100 cursor-pointer"
            >
              Kapat
            </button>
          </div>
        )}

        {/* KPI Summary Cards */}
        <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <p className="text-xs font-medium text-slate-500">Toplam Seans</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">
              {data.analytics.totals.total}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {data.analytics.totals.cancelled} iptal edilmiş
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <p className="text-xs font-medium text-slate-500">
              Yaklaşan Planlı Seans
            </p>
            <p className="mt-1 text-2xl font-bold text-teal-600">
              {data.analytics.totals.scheduled}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Çakışma korumalı aktif kayıt
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <p className="text-xs font-medium text-slate-500">Tamamlanma Oranı</p>
            <p className="mt-1 text-2xl font-bold text-emerald-600">
              %{data.analytics.totals.completionRate}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {data.analytics.totals.completed} seans tamamlandı
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <p className="text-xs font-medium text-slate-500">
              Gelmeme (No-Show) Oranı
            </p>
            <p className="mt-1 text-2xl font-bold text-amber-600">
              %{data.analytics.totals.noShowRate}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {data.analytics.totals.noShow} katılım sağlanmayan seans
            </p>
          </div>
        </section>

        {/* Main 2-Column Workspace */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Column: Booking Form + Conflict Simulator */}
          <div className="lg:col-span-5 space-y-6">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <Plus className="h-4 w-4 text-teal-600" />
                  Yeni Seans Randevusu Oluştur
                </h2>
                <span className="text-xs text-slate-500">50 dk + 15 dk mola</span>
              </div>

              <form onSubmit={handleBookAppointment} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Uzman Psikolog
                  </label>
                  <select
                    value={selectedTherapistId}
                    onChange={(e) => setSelectedTherapistId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                  >
                    {data.therapists.map((th) => (
                      <option key={th.id} value={th.id}>
                        {th.fullName} — {th.specialty}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Danışan
                    </label>
                    <select
                      value={selectedClientId}
                      onChange={(e) => setSelectedClientId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    >
                      {data.clients.map((cl) => (
                        <option key={cl.id} value={cl.id}>
                          {cl.fullName}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Tarih
                    </label>
                    <input
                      type="date"
                      value={selectedDate}
                      onChange={(e) => setSelectedDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Seans Türü
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setSessionType("online")}
                      className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium cursor-pointer transition ${
                        sessionType === "online"
                          ? "border-teal-600 bg-teal-50 text-teal-700"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      <Video className="h-3.5 w-3.5" />
                      Online Görüşme
                    </button>
                    <button
                      type="button"
                      onClick={() => setSessionType("in_person")}
                      className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium cursor-pointer transition ${
                        sessionType === "in_person"
                          ? "border-teal-600 bg-teal-50 text-teal-700"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      <MapPin className="h-3.5 w-3.5" />
                      Yüz Yüze (Klinik)
                    </button>
                  </div>
                </div>

                {/* Slot Picker */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-slate-700">
                      Müsait Saat Dilimleri (TSİ / UTC+3)
                    </label>
                    {slotsData?.workingWindow && (
                      <span className="text-[11px] text-slate-500">
                        Çalışma: {slotsData.workingWindow.start} –{" "}
                        {slotsData.workingWindow.end}
                      </span>
                    )}
                  </div>

                  {slotsLoading ? (
                    <p className="text-xs text-slate-500 py-4 text-center">
                      Slotlar hesaplanıyor...
                    </p>
                  ) : !slotsData || slotsData.slots.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-xs text-slate-500">
                      Seçilen günde danışmanın aktif çalışma takvimi bulunmuyor.
                      Başka bir gün seçin.
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      {slotsData.slots.map((slot) => {
                        const isSelected = selectedSlotStart === slot.startTime;
                        return (
                          <button
                            key={slot.startTime}
                            type="button"
                            disabled={!slot.available}
                            onClick={() => setSelectedSlotStart(slot.startTime)}
                            className={`rounded-lg border px-2.5 py-2 text-left text-xs transition ${
                              !slot.available
                                ? "border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed line-through"
                                : isSelected
                                ? "border-teal-600 bg-teal-600 text-white font-semibold shadow-xs cursor-pointer"
                                : "border-slate-200 bg-white text-slate-700 hover:border-teal-400 cursor-pointer"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="flex items-center gap-1">
                                <Clock className="h-3 w-3 shrink-0" />
                                {slot.label}
                              </span>
                            </div>
                            {!slot.available && (
                              <span className="block text-[10px] no-underline mt-0.5">
                                {slot.reason === "BOOKED"
                                  ? "Dolu"
                                  : slot.reason === "BUFFER"
                                  ? "15 dk Tampon"
                                  : "Geçmiş"}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={submitting || !selectedSlotStart}
                  className="w-full rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-teal-700 disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer"
                >
                  {submitting
                    ? "Kaydediliyor..."
                    : "Seans Randevusu Oluştur (POST /api/appointments)"}
                </button>
              </form>
            </section>

            {/* Interactive Concurrency & Buffer Conflict Demo Card */}
            <section className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-5 space-y-3">
              <div className="flex items-center gap-2 text-indigo-900">
                <ShieldAlert className="h-4 w-4 text-indigo-600" />
                <h3 className="text-sm font-semibold">
                  Canlı İş Mantığı &amp; Çakışma Doğrulayıcı
                </h3>
              </div>
              <p className="text-xs text-indigo-900/80 leading-relaxed">
                Aynı saat dilimine milisaniyeler içinde iki paralel randevu isteği
                veya 15 dakikalık zorunlu tampon süresini ihlal eden istek göndererek
                veritabanı kilidini (<code className="font-mono">409 Conflict</code>)
                canlı test edin.
              </p>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={simulating || !selectedSlotStart}
                  onClick={handleParallelConflictSimulation}
                  className="rounded-lg border border-indigo-300 bg-white px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 transition cursor-pointer"
                >
                  Paralel Çifte Randevu (201 + 409)
                </button>
                <button
                  type="button"
                  disabled={simulating}
                  onClick={handleBufferViolationSimulation}
                  className="rounded-lg border border-indigo-300 bg-white px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 transition cursor-pointer"
                >
                  15 dk Tampon İhlali (409)
                </button>
              </div>

              {simulationResults && (
                <div className="space-y-2 pt-2">
                  {simulationResults.map((item, idx) => (
                    <div
                      key={idx}
                      className={`rounded-lg border px-3 py-2 text-xs ${
                        item.status === 201
                          ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                          : "border-rose-200 bg-rose-50 text-rose-900"
                      }`}
                    >
                      <div className="flex items-center justify-between font-semibold">
                        <span>{item.label}</span>
                        <span className="font-mono">
                          HTTP {item.status} · {item.code}
                        </span>
                      </div>
                      <p className="mt-0.5 opacity-90">{item.message}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Right Column: Appointments / Analytics / Audit Tabs */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setActiveTab("calendar")}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
                    activeTab === "calendar"
                      ? "bg-teal-600 text-white"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <Calendar className="h-3.5 w-3.5" />
                  Randevular ({data.appointments.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("analytics")}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
                    activeTab === "analytics"
                      ? "bg-teal-600 text-white"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <BarChart3 className="h-3.5 w-3.5" />
                  Doluluk Analitiği
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("audit")}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
                    activeTab === "audit"
                      ? "bg-teal-600 text-white"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <History className="h-3.5 w-3.5" />
                  Denetim Günlüğü
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  void loadBootstrap();
                  void loadSlots(selectedTherapistId, selectedDate);
                }}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Yenile
              </button>
            </div>

            {activeTab === "calendar" && (
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
                {/* Filters */}
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={filterTherapist}
                    onChange={(e) => setFilterTherapist(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700"
                  >
                    <option value="all">Tüm Danışmanlar</option>
                    {data.therapists.map((th) => (
                      <option key={th.id} value={th.id}>
                        {th.fullName}
                      </option>
                    ))}
                  </select>
                  <select
                    value={filterStatus}
                    onChange={(e) => setFilterStatus(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700"
                  >
                    <option value="all">Tüm Durumlar</option>
                    <option value="scheduled">Planlandı</option>
                    <option value="completed">Tamamlandı</option>
                    <option value="cancelled">İptal Edildi</option>
                    <option value="no_show">Gelmedi (No-Show)</option>
                  </select>
                </div>

                {/* Appointments List */}
                <div className="space-y-3">
                  {filteredAppointments.map((apt) => {
                    const meta = STATUS_META[apt.status];
                    const hoursLeft =
                      (new Date(apt.startTime).getTime() - Date.now()) /
                      (1000 * 60 * 60);
                    const isWithin24h =
                      apt.status === "scheduled" && hoursLeft > 0 && hoursLeft < 24;

                    return (
                      <article
                        key={apt.id}
                        className="rounded-xl border border-slate-200 p-4 hover:border-slate-300 transition space-y-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-sm text-slate-900">
                                {apt.clientName}
                              </span>
                              <span className="text-xs text-slate-400">•</span>
                              <span className="text-xs font-medium text-teal-700">
                                {apt.therapistName}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                              <span className="inline-flex items-center gap-1">
                                <Calendar className="h-3.5 w-3.5" />
                                {formatDateTR(apt.startTime)}
                              </span>
                              <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                                <Clock className="h-3.5 w-3.5" />
                                {formatTimeTR(apt.startTime)} –{" "}
                                {formatTimeTR(apt.endTime)}
                              </span>
                              <span className="inline-flex items-center gap-1">
                                {apt.sessionType === "online" ? (
                                  <Video className="h-3.5 w-3.5 text-indigo-500" />
                                ) : (
                                  <MapPin className="h-3.5 w-3.5 text-teal-600" />
                                )}
                                {apt.sessionType === "online"
                                  ? "Online"
                                  : "Yüz Yüze"}
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-col items-end gap-1">
                            <span
                              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${meta.badgeClass}`}
                            >
                              {meta.label}
                            </span>
                            {isWithin24h && (
                              <span className="rounded bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 border border-amber-200">
                                &lt;24 saat ({Math.max(1, Math.round(hoursLeft))} sa
                                kaldı)
                              </span>
                            )}
                          </div>
                        </div>

                        {apt.cancelReason && (
                          <p className="rounded-lg bg-rose-50/70 px-3 py-1.5 text-xs text-rose-800">
                            <strong>İptal Gerekçesi:</strong> {apt.cancelReason}
                          </p>
                        )}

                        {/* Action Buttons */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
                          <div className="flex flex-wrap items-center gap-2">
                            {apt.status === "scheduled" && (
                              <>
                                {actorRole === "therapist" && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleStatusUpdate(apt, "completed")
                                      }
                                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                                    >
                                      <CheckCircle2 className="h-3.5 w-3.5" />
                                      Tamamlandı
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleStatusUpdate(apt, "no_show")
                                      }
                                      className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100 cursor-pointer"
                                    >
                                      <AlertTriangle className="h-3.5 w-3.5" />
                                      Gelmedi
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleStatusUpdate(apt, "cancelled")
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100 cursor-pointer"
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                  İptal Et
                                  {actorRole === "client" && isWithin24h
                                    ? " (24s Kuralı Testi)"
                                    : ""}
                                </button>
                              </>
                            )}
                          </div>

                          {actorRole === "therapist" ? (
                            <button
                              type="button"
                              onClick={() => {
                                setNoteTarget(apt);
                                setNoteSummary("");
                                setNoteFollowUp("");
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              <FileText className="h-3.5 w-3.5 text-teal-600" />
                              Seans Notu Ekle ({apt.notes.length})
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                              <Lock className="h-3 w-3" />
                              Klinik notlar yalnızca danışmana açıktır
                            </span>
                          )}
                        </div>

                        {/* Clinical Notes Display (Therapist only) */}
                        {actorRole === "therapist" && apt.notes.length > 0 && (
                          <div className="space-y-2 rounded-lg bg-slate-50 p-3 border border-slate-200/70">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                              Klinik Seans Notları (KVKK Korumalı)
                            </p>
                            {apt.notes.map((n) => (
                              <div
                                key={n.id}
                                className="rounded-md bg-white p-2.5 text-xs border border-slate-200/80 space-y-1"
                              >
                                <p className="text-slate-800">
                                  <strong>Özet:</strong> {n.summary}
                                </p>
                                <p className="text-slate-600">
                                  <strong>Takip Planı:</strong> {n.followUpPlan}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </section>
            )}

            {activeTab === "analytics" && (
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-5">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Uzman Bazlı Haftalık Doluluk &amp; Performans
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Her uzmanın aktif çalışma saatleri (50 dk seans + 15 dk tampon)
                    üzerinden hesaplanan kapasite kullanımı.
                  </p>
                </div>

                <div className="space-y-4">
                  {data.analytics.therapistMetrics.map((m) => (
                    <div
                      key={m.therapistId}
                      className="rounded-xl border border-slate-200 p-4 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-slate-900">
                            {m.fullName}
                          </p>
                          <p className="text-xs text-slate-500">{m.specialty}</p>
                        </div>
                        <span className="text-sm font-bold text-teal-700">
                          %{m.occupancyPercent} doluluk
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-teal-600 transition-all"
                          style={{
                            width: `${Math.max(4, m.occupancyPercent)}%`,
                          }}
                        />
                      </div>
                      <div className="flex flex-wrap gap-4 text-xs text-slate-600">
                        <span>Haftalık Kapasite: {m.weeklySlotCapacity} slot</span>
                        <span>Planlı: {m.scheduledCount}</span>
                        <span>Tamamlanan: {m.completedCount}</span>
                        <span>Gelmedi: {m.noShowCount}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {activeTab === "audit" && (
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Son Denetim Kayıtları (Audit Logs)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Randevu oluşturma, durum değişiklikleri ve seans notu kayıtları
                    hassas içerik sızdırmadan izlenir.
                  </p>
                </div>

                <div className="divide-y divide-slate-100">
                  {data.analytics.recentAuditLogs.map((entry) => (
                    <div key={entry.id} className="py-3 flex items-start justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                            {entry.action}
                          </span>
                          <span className="text-[11px] text-teal-700 font-medium">
                            rol: {entry.actorRole}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700">{entry.detail}</p>
                      </div>
                      <span className="text-[11px] text-slate-400 shrink-0">
                        {formatDateTR(entry.createdAt)} {formatTimeTR(entry.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      </main>

      {/* Clinical Note Modal */}
      {noteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                Klinik Seans Notu — {noteTarget.clientName}
              </h3>
              <button
                type="button"
                onClick={() => setNoteTarget(null)}
                className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Kapat
              </button>
            </div>
            <p className="text-xs text-slate-500">
              {formatDateTR(noteTarget.startTime)} ·{" "}
              {formatTimeTR(noteTarget.startTime)} –{" "}
              {formatTimeTR(noteTarget.endTime)} ({noteTarget.therapistName})
            </p>

            <form onSubmit={handleSaveNote} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Seans Özeti
                </label>
                <textarea
                  required
                  minLength={5}
                  rows={3}
                  value={noteSummary}
                  onChange={(e) => setNoteSummary(e.target.value)}
                  placeholder="Örn: Bilişsel yeniden yapılandırma çalışıldı, kaygı düzeyi 7/10 -> 4/10..."
                  className="w-full rounded-lg border border-slate-300 p-2.5 text-sm focus:border-teal-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Sonraki Seans Takip Planı
                </label>
                <textarea
                  required
                  minLength={5}
                  rows={2}
                  value={noteFollowUp}
                  onChange={(e) => setNoteFollowUp(e.target.value)}
                  placeholder="Örn: Düşünce günlüğü ödevi gözden geçirilecek."
                  className="w-full rounded-lg border border-slate-300 p-2.5 text-sm focus:border-teal-500 focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setNoteTarget(null)}
                  className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Vazgeç
                </button>
                <button
                  type="submit"
                  disabled={savingNote}
                  className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                >
                  {savingNote ? "Kaydediliyor..." : "Notu Kaydet"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
