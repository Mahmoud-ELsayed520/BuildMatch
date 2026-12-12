import React, { createContext, useContext, useEffect, useRef, useState } from 'react';

const NotificationContext = createContext(null);

export function NotificationProvider({ children }) {
  const [toast, setToast] = useState(null);
  const notificationTimer = useRef(null);

  useEffect(() => () => {
    if (notificationTimer.current !== null) {
      window.clearTimeout(notificationTimer.current);
    }
  }, []);

  const showNotification = (message, type = 'info') => {
    if (notificationTimer.current !== null) {
      window.clearTimeout(notificationTimer.current);
    }
    setToast({ message, type, id: Date.now() });
    notificationTimer.current = window.setTimeout(() => {
      notificationTimer.current = null;
      setToast(null);
    }, 4000);
  };

  return (
    <NotificationContext.Provider value={{ showNotification }}>
      {children}
      {toast && (
        <div
          role={toast.type === 'error' ? 'alert' : 'status'}
          aria-live={toast.type === 'error' ? 'assertive' : 'polite'}
          aria-atomic="true"
          className="fixed bottom-4 right-4 z-50 flex items-center gap-3 px-4 py-3 rounded-lg shadow-lg text-sm transition-all duration-300 animate-slide-up bg-white border border-gray-200"
        >
          <span
            className={`w-2.5 h-2.5 rounded-full ${
              toast.type === 'error'
                ? 'bg-red-500'
                : toast.type === 'success'
                ? 'bg-green-500'
                : 'bg-blue-500'
            }`}
          />
          <span className="text-gray-800 font-medium">{toast.message}</span>
        </div>
      )}
    </NotificationContext.Provider>
  );
}

export function useNotification() {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error('useNotification must be used within NotificationProvider');
  return ctx;
}
