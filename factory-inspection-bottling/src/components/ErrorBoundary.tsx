import React from "react";
export default class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: boolean }
> {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  render() {
    if (this.state.error)
      return (
        <div className="fatal">
          <h1>ไม่สามารถแสดงหน้านี้ได้</h1>
          <p>กรุณาโหลดหน้าใหม่ หากยังพบปัญหา ให้ติดต่อผู้ดูแลของโรงงาน</p>
          <button className="button primary" onClick={() => location.reload()}>
            โหลดใหม่
          </button>
        </div>
      );
    return this.props.children;
  }
}
