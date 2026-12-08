import { useEffect, useRef, useState } from "react";
import { Camera, Save, Upload, X } from "lucide-react";
import { errorText, useApp } from "./AppContext";
import { ErrorBox } from "./UI";
import {
  machinePhoto,
  prepareMachinePhoto,
  saveMachinePhoto,
} from "../services/machine-photos";
import type { Machine } from "../types";

function useMachinePhoto(machineId: string) {
  const [photo, setPhoto] = useState<{
    id: string;
    image: string | null;
    error?: string;
  }>();
  useEffect(() => {
    let current = true;
    void machinePhoto(machineId)
      .then((image) => {
        if (current) setPhoto({ id: machineId, image });
      })
      .catch(() => {
        if (current)
          setPhoto({
            id: machineId,
            image: null,
            error: "โหลดรูปเครื่องจักรไม่ได้",
          });
      });
    return () => {
      current = false;
    };
  }, [machineId]);
  return photo?.id === machineId ? photo : undefined;
}

function PhotoFrame({
  name,
  image,
  label,
}: {
  name: string;
  image?: string | null;
  label: string;
}) {
  return (
    <div className="machine-photo-frame">
      {image ? (
        <img src={image} alt={`รูป${name}`} />
      ) : (
        <div className="machine-photo-empty">
          <Camera size={30} aria-hidden="true" />
          <span>{label}</span>
        </div>
      )}
    </div>
  );
}

export function SelectedMachine({ machine }: { machine: Machine }) {
  const photo = useMachinePhoto(machine.id);
  return (
    <aside className="panel selected-machine" aria-label="เครื่องที่เลือก">
      <h2>เครื่องที่เลือก</h2>
      <div className="machine-identity" aria-live="polite">
        <strong>{machine.name}</strong>
        <span>{machine.assetCode}</span>
      </div>
      <PhotoFrame
        name={machine.name}
        image={photo?.image}
        label={
          photo?.error ?? (photo ? "ยังไม่มีรูปเครื่องจักร" : "กำลังโหลดรูป…")
        }
      />
    </aside>
  );
}

export function MachinePhotoEditor({
  machine,
  onClose,
}: {
  machine: Machine;
  onClose: () => void;
}) {
  const app = useApp();
  const dialog = useRef<HTMLDialogElement>(null);
  const saved = useMachinePhoto(machine.id);
  const [preview, setPreview] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  const select = async (file: File) => {
    setBusy(true);
    setError("");
    try {
      setPreview(await prepareMachinePhoto(file));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (!preview || !app.profile) return;
    setBusy(true);
    setError("");
    try {
      await saveMachinePhoto(machine.id, preview, app.profile);
      app.notify("บันทึกรูปเครื่องจักรแล้ว");
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <dialog
      ref={dialog}
      className="machine-photo-editor"
      aria-labelledby="machine-photo-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header>
        <div>
          <h2 id="machine-photo-title">รูปเครื่องจักร</h2>
          <p>
            {machine.name} · {machine.assetCode}
          </p>
        </div>
        <button
          className="icon-button"
          type="button"
          onClick={onClose}
          disabled={busy}
          aria-label="ปิดหน้าจัดการรูป"
        >
          <X size={20} />
        </button>
      </header>
      <PhotoFrame
        name={machine.name}
        image={preview ?? saved?.image}
        label={
          saved?.error ?? (saved ? "ยังไม่มีรูปเครื่องจักร" : "กำลังโหลดรูป…")
        }
      />
      <ErrorBox message={error} />
      <div className="button-row">
        <label className="button machine-photo-upload">
          <Upload size={17} aria-hidden="true" /> เลือกรูป
          <input
            type="file"
            aria-label="เลือกรูปเครื่องจักร"
            accept="image/jpeg,image/png,image/webp"
            disabled={busy}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void select(file);
            }}
          />
        </label>
        <button
          className="button primary"
          type="button"
          disabled={!preview || busy}
          onClick={() => void save()}
        >
          <Save size={17} aria-hidden="true" />{" "}
          {busy ? "กำลังดำเนินการ…" : "บันทึกรูป"}
        </button>
      </div>
    </dialog>
  );
}
