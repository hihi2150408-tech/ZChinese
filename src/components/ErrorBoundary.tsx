import React from "react";

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || "Đã xảy ra lỗi ngoài ý muốn.",
    };
  }

  componentDidCatch(error: Error) {
    console.error("ErrorBoundary caught:", error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#FAF6F0] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl border border-[#E5D8C6] bg-white p-6 space-y-3 shadow-sm">
            <h2 className="text-lg font-bold text-[#B91C1C]">
              Đã xảy ra sự cố hiển thị
            </h2>
            <p className="text-xs text-[#475569] leading-relaxed break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: "" })}
              className="rounded-xl bg-[#C95B0C] hover:bg-[#B04D09] text-white px-4 py-2 text-xs font-bold cursor-pointer"
            >
              Thử tải lại giao diện
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
