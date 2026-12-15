import { useEffect } from "react";

export default function PageTitle({ title }: { title: string }) {
  useEffect(() => {
    document.title = `${title} · KasFlow`;
  }, [title]);
  return (
    <h1 id="page-title" className="page-title">
      {title}
    </h1>
  );
}
