import { SchoolsTabs } from "@/components/schools/schools-tabs";

export default function SchoolsLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SchoolsTabs />
      {children}
    </>
  );
}
