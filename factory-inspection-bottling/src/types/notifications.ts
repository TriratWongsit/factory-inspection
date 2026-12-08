export interface RecipientBinding {
  uid: string;
  role: string;
  machineId: string;
  email: string;
  source: "firebase-auth" | "backup" | "external";
  assignment: string;
}
import type { Timestamp } from "firebase/firestore";
export interface NotificationSettings {
  workflowEnabled: boolean; // Legacy Worker safety switch, kept false.
  notificationMode?: "automatic-role";
  emergencyStop?: boolean;
  expectedSenderEmail: string;
  testRecipient: string;
  appBaseUrl: string;
  overdueHours: number;
  enabledEvents?: string[];
  readinessMachineId?: string;
  readinessReviewerUid?: string;
  readinessAcknowledgerUid?: string;
  readinessOperatorUid?: string;
  readinessRouteId?: string;
  readinessRecipientUid?: string;
  readinessDepartmentId?: string;
  updatedAt?: Timestamp;
  updatedBy?: string;
}
export interface NotificationRoute {
  externalRecipientsEnabled?: boolean;
  active: boolean;
  reviewerEmails: string[];
  supervisorEmails: string[];
  acknowledgerEmails: string[];
  criticalEmails: string[];
  criticalItemIds: string[];
  supervisorUids?: string[];
  criticalUids?: string[];
  updatedAt?: Timestamp;
  updatedBy?: string;
}
export interface NotificationRecipient {
  userId: string;
  displayName: string;
  email: string;
  delivery?: "default" | "backup" | "both";
  active: boolean;
  updatedAt?: Timestamp;
  updatedBy?: string;
}
export interface NotificationRuntime {
  workerVersion?: number;
  effectiveWorkflowEnabled?: boolean;
  workflowReadinessError?: string;
  adminAlert?: string;
  adminAlertCode?: string;
  adminAlertEventId?: string;
  adminAlertAt?: Timestamp;
  authLookupReady?: boolean;
  authLookupError?: string;
  recipientHealth?: {
    reviewer?: "ready" | "missing" | "unknown";
    acknowledger?: "ready" | "missing" | "unknown";
  };
  recipientHealthAt?: Timestamp;
  verifiedSender?: string;
  verifiedTestRecipient?: string;
  lastSuccessfulTestAt?: Timestamp;
  lastTestEventId?: string;
  heartbeatAt?: Timestamp;
  lastError?: string;
  sender?: string;
  triggerMinutes?: number;
}
export interface NotificationOutbox {
  id: string;
  eventId: string;
  eventType: string;
  inspectionId: string;
  sourceRevision: number;
  sourceStatus: string;
  status: "Pending" | "Sent" | "Failed" | "Retry";
  deliveryState: string;
  attempts: number;
  uncertain: boolean;
  retryAllowed: boolean;
  createdBy: string;
  createdAt?: Timestamp;
  availableAt?: Timestamp;
  sentAt?: Timestamp;
  lastError?: string;
  errorCode?: string;
  recipientEmails?: string[];
  recipientBindings?: RecipientBinding[];
  sender?: string;
}
export interface NotificationLog {
  id: string;
  eventId: string;
  eventType: string;
  inspectionId: string;
  attempt: number;
  status: string;
  at?: Timestamp;
  sender?: string;
  recipientEmails?: string[];
  recipientBindings?: RecipientBinding[];
  subject?: string;
  errorMessage?: string;
  uncertain?: boolean;
}

export interface VerifiedAuthEmail {
  userId: string;
  email: string;
  emailVerified: boolean;
  provider: string;
  disabled: boolean;
  updatedAt?: Timestamp;
}
