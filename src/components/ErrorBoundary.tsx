import React from 'react';
import { AlertTriangle, RefreshCw, Download } from 'lucide-react';
import { saveBlobToDevice } from '../utils/nativeFiles';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  errorInfo: React.ErrorInfo | null;
  notice: string | null;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null, notice: null };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('App crashed:', error, errorInfo);
    this.setState({ errorInfo });
  }

  handleReload = () => {
    window.location.reload();
  };

  handleEmergencyBackup = async () => {
    try {
      const raw = localStorage.getItem('universalTimetable');
      const scenarios = localStorage.getItem('utScenarios') || '{}';
      const payload = {
        app: 'TimetableGrid',
        version: 4,
        exportedAt: new Date().toISOString(),
        emergencyBackup: true,
        data: raw ? JSON.parse(raw) : null,
        scenarios: JSON.parse(scenarios)
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'text/plain' });
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      const fileName = `timetablegrid-emergency-backup-${stamp}.txt`;

      const outcome = await saveBlobToDevice(blob, fileName, {
        mimeType: 'text/plain',
        title: 'TimetableGrid Emergency Backup',
        dialogTitle: 'Save Emergency Backup'
      });
      if (outcome.kind === 'android-saved') {
        this.setState({ notice: `Emergency backup saved to ${outcome.saved.displayPath}.` });
      } else if (outcome.kind !== 'cancelled') {
        this.setState({ notice: `Emergency backup ready (${fileName}).` });
      }
    } catch (e) {
      this.setState({ notice: `Could not create backup: ${(e as Error).message}` });
    }
  };

  handleCopyError = () => {
    const err = this.state.error;
    const info = this.state.errorInfo;
    const text = [
      'TimetableGrid Error Report',
      '=====================',
      'Time: ' + new Date().toISOString(),
      'Message: ' + (err?.message || 'unknown'),
      'Stack: ' + (err?.stack || 'n/a'),
      'Component Stack: ' + (info?.componentStack || 'n/a')
    ].join('\n');

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => this.setState({ notice: 'Error details copied to clipboard.' }),
        () => this.setState({ notice: 'Could not copy automatically. Please screenshot this screen.' })
      );
    } else {
      this.setState({ notice: 'Clipboard unavailable. Please screenshot this screen.' });
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const err = this.state.error;
    const stack = err?.stack ? String(err.stack).split('\n').slice(0, 6).join('\n') : 'No stack trace.';

    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[#F6F5F1] dark:bg-[#111210]">
        <div className="w-full max-w-md bg-white dark:bg-[#1A1C19] rounded-2xl p-6 shadow-xl border border-[#E2DFD7] dark:border-[#2D302A]">
          <div className="flex items-center gap-3 mb-3">
            <AlertTriangle className="w-6 h-6 text-[#991B1B] dark:text-[#F87171] shrink-0" />
            <h2 className="text-lg font-bold text-[#1C1D1A] dark:text-[#ECEBE6]">
              Something went wrong
            </h2>
          </div>

          <p className="text-sm text-[#5C5B55] dark:text-[#A6A59D] leading-relaxed mb-4">
            TimetableGrid hit an unexpected error. Your saved data is still on this device — download an emergency backup before reloading if needed.
          </p>

          {this.state.notice && (
            <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-[#E6F0EC] dark:bg-[#192C23] text-[#1B4D3E] dark:text-[#6BB68E] text-xs font-semibold">
              {this.state.notice}
            </div>
          )}

          <div className="mb-4 p-3 bg-[#F6F5F1] dark:bg-[#111210] rounded-xl border border-[#E2DFD7] dark:border-[#2D302A]">
            <div className="text-[11px] font-semibold text-[#7C7A72] uppercase tracking-wider mb-1">
              Error Message
            </div>
            <div className="text-xs font-mono text-[#991B1B] dark:text-[#FCA5A5] break-all mb-2">
              {err?.message || 'Unknown error'}
            </div>
            <div className="text-[11px] font-semibold text-[#7C7A72] uppercase tracking-wider mb-1">
              Stack (first lines)
            </div>
            <pre className="text-[11px] font-mono text-[#5C5B55] dark:text-[#A6A59D] whitespace-pre-wrap break-all max-h-32 overflow-auto">
              {stack}
            </pre>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={this.handleEmergencyBackup}
              className="w-full min-h-[44px] px-4 bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#4E9670] dark:hover:bg-[#5CA880] text-white dark:text-[#0B1610] font-semibold text-sm rounded-xl transition-colors flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" />
              <span>Download Emergency Backup (.txt)</span>
            </button>

            <button
              type="button"
              onClick={this.handleReload}
              className="w-full min-h-[44px] px-4 bg-white dark:bg-[#222520] hover:bg-[#F6F5F1] dark:hover:bg-[#2B2E28] text-[#1C1D1A] dark:text-[#ECEBE6] font-semibold text-sm rounded-xl border border-[#E2DFD7] dark:border-[#2D302A] transition-colors flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Reload App</span>
            </button>

            <button
              type="button"
              onClick={this.handleCopyError}
              className="w-full min-h-[44px] px-4 bg-transparent hover:bg-[#F6F5F1] dark:hover:bg-[#222520] text-[#5C5B55] dark:text-[#A6A59D] font-semibold text-xs rounded-xl transition-colors"
            >
              Copy error details
            </button>
          </div>
        </div>
      </div>
    );
  }
}