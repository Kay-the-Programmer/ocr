import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 left-3 right-3 z-40 flex items-center justify-center gap-2 rounded-lg border border-amber-600/30 bg-amber-600 px-3.5 py-2 text-xs font-medium text-white shadow-lg sm:left-4 sm:right-auto lg:bottom-4"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span>Offline mode — local OCR and cached models remain available</span>
    </div>
  );
}
