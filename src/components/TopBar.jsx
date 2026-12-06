export default function TopBar({ section, detail }) {
  return (
    <header className="topbar">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <span>Workspace</span>
        <span aria-hidden="true">/</span>
        <span aria-current={detail ? undefined : 'page'}>{section.label}</span>
        {detail && (
          <>
            <span aria-hidden="true">/</span>
            <span aria-current="page">{detail}</span>
          </>
        )}
      </nav>
    </header>
  );
}
