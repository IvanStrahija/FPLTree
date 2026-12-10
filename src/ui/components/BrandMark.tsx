export function BrandMark({ onClick }: { onClick?: () => void }) {
  const inner = (
    <>
      <svg className="brand__glyph" viewBox="0 0 32 32" width="26" height="26" aria-hidden>
        <path d="M3 18 H29" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" fill="none" />
        <path d="M11 18 C 15 18, 15 7, 21 7 H 28" stroke="var(--up)" strokeWidth="2.2" strokeLinecap="round" fill="none" />
        <path d="M15 18 C 19 18, 19 27, 24 27 H 28" stroke="var(--down)" strokeWidth="2.2" strokeLinecap="round" fill="none" />
      </svg>
      <span className="brand__word">
        FPL<b>Tree</b>
      </span>
    </>
  );
  return (
    <>
      {onClick ? (
        <button type="button" className="brand brand--button" onClick={onClick} aria-label="FPLTree, back to start">
          {inner}
        </button>
      ) : (
        <span className="brand">{inner}</span>
      )}
      <span className="beta" title="FPLTree is in beta">
        Beta
      </span>
    </>
  );
}
