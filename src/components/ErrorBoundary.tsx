import React from "react";
import { AlertTriangle } from "lucide-react";

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  confirmReset: boolean;
}

export class AppErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: "", confirmReset: false };
  }

  static getDerivedStateFromError(error: unknown): Partial<ErrorBoundaryState> {
    const msg =
      error instanceof Error
        ? error.message || error.name
        : typeof error === "string"
        ? error
        : "Đã xảy ra lỗi hiển thị không mong muốn.";
    return { hasError: true, errorMessage: msg };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error("AppErrorBoundary caught error:", error, info.componentStack);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleResetCacheAndReload = () => {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (
          k &&
          (k.startsWith("booth3d_markups_v1_") ||
            k.startsWith("booth3d_specs_v1_") ||
            k === "booth_materials" ||
            k === "booth_knowledge_base")
        ) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
    } catch {
      // Ignore storage errors
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full bg-canvas flex items-center justify-center p-6">
          <div
            role="alert"
            className="w-full max-w-md rounded-xl border border-line bg-surface p-6 shadow-modal text-center"
          >
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-danger-soft border border-danger-border text-danger">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h2 className="text-base font-bold text-ink">
              Ứng dụng gặp sự cố hiển thị
            </h2>
            <p className="mt-1.5 text-xs text-ink-secondary leading-relaxed">
              Đã xảy ra lỗi ngoài dự kiến trong phiên làm việc. Vui lòng tải lại trang trước; chỉ xóa bộ nhớ tạm nếu lỗi lặp lại.
            </p>
            {this.state.errorMessage && (
              <div className="mt-3 rounded-lg bg-surface-subtle border border-line px-3 py-2 text-left text-xs font-mono text-ink-secondary break-words">
                {this.state.errorMessage}
              </div>
            )}
            <div className="mt-5 flex flex-col sm:flex-row items-center justify-center gap-2">
              <button
                type="button"
                onClick={this.handleReload}
                className="w-full sm:w-auto px-4 py-2 rounded-lg bg-accent hover:bg-accent-hover text-accent-ink text-xs font-semibold transition-tactile"
              >
                Tải lại ứng dụng
              </button>
              {this.state.confirmReset ? (
                <div className="flex items-center gap-2 w-full sm:w-auto justify-center">
                  <button
                    type="button"
                    onClick={this.handleResetCacheAndReload}
                    className="px-3.5 py-2 rounded-lg bg-danger text-accent-ink text-xs font-semibold transition-tactile"
                  >
                    Xác nhận xóa &amp; tải lại
                  </button>
                  <button
                    type="button"
                    onClick={() => this.setState({ confirmReset: false })}
                    className="px-3 py-2 rounded-lg border border-line-strong bg-surface hover:bg-surface-subtle text-ink-secondary text-xs font-medium transition-tactile"
                  >
                    Hủy
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => this.setState({ confirmReset: true })}
                  className="w-full sm:w-auto px-4 py-2 rounded-lg border border-line-strong bg-surface hover:bg-surface-subtle text-ink-secondary text-xs font-semibold transition-tactile"
                >
                  Xóa bộ nhớ tạm
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
