import { useEffect, useRef, useState } from 'react';

function EyeIcon({ open }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
      {!open && <path d="M4 4l16 16" />}
    </svg>
  );
}

// AC-11.6: the input is uncontrolled, so the key never becomes a value="" attribute in the DOM.
// Its text is set through the DOM property whenever `syncKey` changes (load, cancel, clear,
// switching provider).
export default function SecretInput({ id, value, syncKey, onChange, placeholder, label, describedBy }) {
  const inputRef = useRef(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (inputRef.current) inputRef.current.value = value;
    setShown(false);
    // Only re-sync on syncKey changes; typing updates the DOM directly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncKey]);

  return (
    <div className="settings-input-wrap">
      <input
        ref={inputRef}
        id={id}
        type={shown ? 'text' : 'password'}
        className="settings-input has-icon"
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        aria-describedby={describedBy}
        onChange={(event) => onChange(event.target.value)}
      />
      <button
        type="button"
        className="settings-input-icon"
        aria-label={shown ? `Hide ${label}` : `Show ${label}`}
        aria-pressed={shown}
        onClick={() => setShown(!shown)}
      >
        <EyeIcon open={!shown} />
      </button>
    </div>
  );
}
