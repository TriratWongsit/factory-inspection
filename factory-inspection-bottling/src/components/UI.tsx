import type { ReactNode } from "react";
import { CircleAlert, Inbox, LoaderCircle } from "lucide-react";
import type { Status } from "../types";
import { statusLabels } from "../lib/workflow";
export function Badge({ status, label }: { status: Status; label?: string }) {
  return (
    <span className={`badge ${status.toLowerCase()}`}>
      <i />
      {label || statusLabels[status]}
    </span>
  );
}
export function Empty({
  title = "ยังไม่มีข้อมูล",
  children,
}: {
  title?: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <Inbox size={30} strokeWidth={1.5} />
      <h3>{title}</h3>
      <p>{children || "เมื่อมีข้อมูล รายการจะแสดงที่นี่"}</p>
    </div>
  );
}
export function Loading() {
  return (
    <div className="loading" role="status">
      <LoaderCircle className="spin" /> กำลังโหลดข้อมูล…
    </div>
  );
}
export function ErrorBox({ message }: { message: string }) {
  return message ? (
    <div className="error-box" role="alert">
      <CircleAlert size={20} />
      <span className="whitespace-pre-line">{message}</span>
    </div>
  ) : null;
}
export function PageHead({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-head">
      <div>
        <span className="eyebrow">{eyebrow || "ระบบตรวจเครื่องจักร"}</span>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
}
export function RobotDrawing() {
  return (
    <svg
      viewBox="0 0 300 200"
      fill="none"
      role="img"
      aria-label="ภาพแขนกลในโรงงาน"
    >
      <path
        d="M25 168h250M45 168V93h60v75M202 168V115h55v53"
        stroke="currentColor"
        opacity=".2"
      />
      <path
        d="M83 168v-20h67v20M97 148v-27l-27-45 23-14 37 56-4 30"
        fill="#d0e0d1"
        stroke="#173c34"
        strokeWidth="3"
      />
      <path
        d="m81 68 38-40 62 24-7 22-48-17-28 28"
        fill="#e8eddf"
        stroke="#173c34"
        strokeWidth="3"
      />
      <path
        d="m170 56 47 28-10 18-48-29"
        fill="#d0e0d1"
        stroke="#173c34"
        strokeWidth="3"
      />
      <circle cx="86" cy="74" r="12" fill="#173c34" />
      <circle cx="86" cy="74" r="5" fill="#dbe8ca" />
      <circle cx="125" cy="44" r="11" fill="#173c34" />
      <circle cx="174" cy="62" r="10" fill="#173c34" />
      <path
        d="m210 96 8 14m-11-2-6 13m23-13 4 13"
        stroke="#173c34"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <path
        d="M189 146v-21h40v21l-20 10-20-10Z"
        fill="#d9b98c"
        stroke="#173c34"
        strokeWidth="2"
      />
      <path
        d="m189 125 20 10 20-10m-20 10v21"
        stroke="#173c34"
        strokeWidth="2"
      />
      <path d="M163 162h97v7h-97z" fill="#173c34" />
      <path d="M171 169v15m80-15v15" stroke="#173c34" strokeWidth="3" />
      <circle cx="175" cy="165" r="2" fill="white" />
      <circle cx="191" cy="165" r="2" fill="white" />
      <circle cx="207" cy="165" r="2" fill="white" />
      <circle cx="223" cy="165" r="2" fill="white" />
      <circle cx="239" cy="165" r="2" fill="white" />
      <path
        d="M245 36h22m-11-11v22M39 45h15m-8-7v14"
        stroke="#789679"
        strokeWidth="2"
      />
      <path
        d="M229 63h34M37 115h15"
        stroke="#789679"
        opacity=".5"
        strokeDasharray="3 4"
      />
    </svg>
  );
}
