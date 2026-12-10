export default function Footer({ detail }: { detail?: string }) {
  return (
    <footer className="profile-footer">
      <span>Co-Cart · Better shopping, together.</span>
      {detail && <small>{detail}</small>}
    </footer>
  );
}
