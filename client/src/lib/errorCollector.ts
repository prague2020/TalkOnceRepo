interface ErrorLog {
  message: string;
  stack?: string;
  timestamp: Date;
  url: string;
}

interface CallDebugLog {
  time: string;
  type: 'log' | 'error';
  message: string;
}

class ErrorCollector {
  private errors: ErrorLog[] = [];
  private maxErrors = 50; // Keep last 50 errors
  private callDebugLogs: CallDebugLog[] = [];
  private maxCallLogs = 200; // Keep last 200 call debug logs

  constructor() {
    // Capture console errors
    const originalError = console.error;
    console.error = (...args: any[]) => {
      this.addError({
        message: args.map(arg => 
          typeof arg === 'object' ? JSON.stringify(arg) : String(arg)
        ).join(' '),
        timestamp: new Date(),
        url: window.location.href,
      });
      originalError.apply(console, args);
    };

    // Capture unhandled errors
    window.addEventListener('error', (event) => {
      this.addError({
        message: event.message,
        stack: event.error?.stack,
        timestamp: new Date(),
        url: window.location.href,
      });
    });

    // Capture unhandled promise rejections
    window.addEventListener('unhandledrejection', (event) => {
      this.addError({
        message: `Unhandled Promise Rejection: ${event.reason}`,
        stack: event.reason?.stack,
        timestamp: new Date(),
        url: window.location.href,
      });
    });
  }

  private addError(error: ErrorLog) {
    this.errors.push(error);
    if (this.errors.length > this.maxErrors) {
      this.errors.shift(); // Remove oldest error
    }
  }

  getErrors(): ErrorLog[] {
    return [...this.errors];
  }

  getErrorsAsString(): string {
    return this.errors
      .map(err => {
        const timestamp = err.timestamp.toISOString();
        const stack = err.stack ? `\nStack: ${err.stack}` : '';
        return `[${timestamp}] ${err.message}${stack}\n`;
      })
      .join('\n');
  }

  clearErrors() {
    this.errors = [];
  }

  // Video call debug log methods
  addCallDebugLog(log: CallDebugLog) {
    this.callDebugLogs.push(log);
    if (this.callDebugLogs.length > this.maxCallLogs) {
      this.callDebugLogs.shift();
    }
  }

  addCallDebugLogs(logs: CallDebugLog[]) {
    logs.forEach(log => this.addCallDebugLog(log));
  }

  getCallDebugLogs(): CallDebugLog[] {
    return [...this.callDebugLogs];
  }

  getCallDebugLogsAsString(): string {
    if (this.callDebugLogs.length === 0) return '';
    
    return this.callDebugLogs
      .map(log => `[${log.time}] ${log.type === 'error' ? '❌ ' : ''}${log.message}`)
      .join('\n');
  }

  clearCallDebugLogs() {
    this.callDebugLogs = [];
  }

  // Get all logs combined for bug reports
  getAllLogsAsString(): string {
    const callLogs = this.getCallDebugLogsAsString();
    const consoleLogs = this.getErrorsAsString();
    
    let combined = '';
    if (callLogs) {
      combined += '=== Video Call Debug Logs ===\n' + callLogs + '\n\n';
    }
    if (consoleLogs) {
      combined += '=== Console Errors ===\n' + consoleLogs;
    }
    return combined || 'No logs captured';
  }

  getBrowserInfo() {
    const ua = navigator.userAgent;
    let browserName = 'Unknown';
    let browserVersion = '';
    let deviceType = 'Desktop';

    // Detect browser
    if (ua.indexOf('Firefox') > -1) {
      browserName = 'Firefox';
      browserVersion = ua.match(/Firefox\/(\d+\.\d+)/)?.[1] || '';
    } else if (ua.indexOf('Chrome') > -1) {
      browserName = 'Chrome';
      browserVersion = ua.match(/Chrome\/(\d+\.\d+)/)?.[1] || '';
    } else if (ua.indexOf('Safari') > -1) {
      browserName = 'Safari';
      browserVersion = ua.match(/Version\/(\d+\.\d+)/)?.[1] || '';
    } else if (ua.indexOf('Edge') > -1) {
      browserName = 'Edge';
      browserVersion = ua.match(/Edge\/(\d+\.\d+)/)?.[1] || '';
    }

    // Detect device type
    if (/Mobile|Android|iPhone|iPad|iPod/.test(ua)) {
      deviceType = 'Mobile';
    } else if (/Tablet|iPad/.test(ua)) {
      deviceType = 'Tablet';
    }

    return { browserName, browserVersion, deviceType };
  }
}

export const errorCollector = new ErrorCollector();
