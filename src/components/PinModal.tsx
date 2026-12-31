import React, { useState, useEffect } from 'react';
import { X } from 'lucide-react';

interface PinModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export const PinModal: React.FC<PinModalProps> = ({ isOpen, onClose, onSuccess }) => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pin || checking) return;
    setChecking(true);
    setError(null);
    try {
      const res = await fetch('/api/pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      });
      if (res.ok) {
        setPin('');
        onSuccess();
        return;
      }
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      setError(body?.error || 'Không kiểm tra được mã PIN.');
      setPin('');
    } catch {
      setError('Không kết nối được máy chủ. Kiểm tra cửa sổ chạy app còn mở không.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pin-modal-title"
    >
      <div className="bg-surface border border-line rounded-[14px] shadow-modal w-full max-w-sm p-6 relative">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 btn btn-bare btn-icon"
          aria-label="Đóng"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="mb-5 pr-8">
          <h2 id="pin-modal-title" className="text-[20px] font-semibold text-ink">Nhập mã PIN</h2>
          <p className="text-[14px] text-ink-secondary mt-1.5">
            Phần quy cách sản xuất chỉ dành cho người quản lý.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <input
              type="password"
              inputMode="numeric"
              pattern="[0-9]*"
              value={pin}
              onChange={(e) => {
                setPin(e.target.value);
                setError(null);
              }}
              placeholder="••••"
              aria-label="Mã PIN"
              aria-invalid={Boolean(error)}
              className={`w-full px-4 py-2.5 text-center text-lg tracking-[0.3em] bg-surface-sunken text-ink border rounded-[8px] focus:outline-none transition-tactile ${
                error
                  ? 'border-danger focus:border-danger'
                  : 'border-line-strong focus:border-accent'
              }`}
              autoFocus
            />
            {error && (
              <p role="alert" className="text-danger text-xs font-medium mt-2 text-center">
                {error}
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={checking || !pin}
            className="btn btn-main w-full !min-h-11"
          >
            {checking ? 'Đang kiểm tra...' : 'Xác nhận'}
          </button>
        </form>
      </div>
    </div>
  );
};
