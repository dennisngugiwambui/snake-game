export default function Brand({ name = 'Snake Arena' }) {
  return (
    <span className="brand">
      <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#4ade80" /><stop offset="1" stopColor="#0ea5a4" /></linearGradient></defs><rect width="32" height="32" rx="10" fill="url(#bg)" /><path d="M8 22.5h9a4 4 0 0 0 0-8h-3a3.2 3.2 0 0 1 0-6.4h8" fill="none" stroke="#052e1b" strokeWidth="4" strokeLinecap="round" /><circle cx="23" cy="8" r="1.5" fill="#fff" /></svg>
      <span>{name}</span>
    </span>
  );
}
