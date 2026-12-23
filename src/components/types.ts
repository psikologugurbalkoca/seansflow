export type ActorRole = "therapist" | "client";
export type AppointmentStatus = "scheduled" | "completed" | "cancelled" | "no_show";

export interface UserItem {
  id: string;
  fullName: string;
  email: string;
  role: string;
  specialty: string | null;
}

export interface ScheduleItem {
  id: string;
  therapistId: string;
  dayOfWeek: number;
  startMinute: number;
  endMinute: number;
  isActive: boolean;
}

export interface SessionNoteItem {
  id: string;
  appointmentId: string;
  authorId: string;
  summary: string;
  followUpPlan: string;
  createdAt: string;
}

export interface EnrichedAppointment {
  id: string;
  therapistId: string;
  clientId: string;
  therapistName: string;
  therapistSpecialty: string;
  clientName: string;
  startTime: string;
  endTime: string;
  sessionType: "online" | "in_person";
  status: AppointmentStatus;
  cancelReason: string | null;
  createdAt: string;
  updatedAt: string;
  notes: SessionNoteItem[];
}

export interface SlotItem {
  startTime: string;
  endTime: string;
  label: string;
  available: boolean;
  reason?: "BOOKED" | "BUFFER" | "PAST";
}

export interface SlotsResponse {
  therapistId: string;
  date: string;
  workingWindow: { start: string; end: string } | null;
  sessionDurationMinutes: number;
  bufferMinutes: number;
  slots: SlotItem[];
}

export interface TherapistMetric {
  therapistId: string;
  fullName: string;
  specialty: string | null;
  totalSessions: number;
  scheduledCount: number;
  completedCount: number;
  noShowCount: number;
  weeklySlotCapacity: number;
  occupancyPercent: number;
}

export interface AuditLogItem {
  id: string;
  appointmentId: string | null;
  actorRole: string;
  action: string;
  detail: string;
  createdAt: string;
}

export interface AnalyticsData {
  totals: {
    total: number;
    scheduled: number;
    completed: number;
    cancelled: number;
    noShow: number;
    completionRate: number;
    noShowRate: number;
  };
  therapistMetrics: TherapistMetric[];
  recentAuditLogs: AuditLogItem[];
}

export interface BootstrapData {
  therapists: UserItem[];
  clients: UserItem[];
  schedules: ScheduleItem[];
  appointments: EnrichedAppointment[];
  analytics: AnalyticsData;
  rules: {
    sessionDurationMinutes: number;
    bufferMinutes: number;
    minCancelHours: number;
  };
}

export interface HealthData {
  status: string;
  service: string;
  version: string;
  timestamp: string;
  database: {
    status: string;
    driver: string;
    latencyMs: number;
  };
}
