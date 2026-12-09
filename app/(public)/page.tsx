import { Blocks, Code2, Cpu, Bot } from "lucide-react";
import { prisma } from "@/lib/db/prisma";
import { getPublicBranches, getTrialCourses } from "@/lib/services/catalog.service";
import { TrialBookingFlow } from "@/components/crm/trial-booking-flow";
import { Badge } from "@/components/ui/badge";

export const dynamic = "force-dynamic";

const TRACK_META: Record<string, { label: string; icon: typeof Bot }> = {
  BLOCK_CODING: { label: "Block coding", icon: Blocks },
  TEXT_CODING: { label: "Text coding", icon: Code2 },
  ELECTRONICS: { label: "Elektronika", icon: Cpu },
  ROBOTICS: { label: "Robotik", icon: Bot },
};

export default async function LandingPage() {
  const [branches, courses] = await Promise.all([getPublicBranches(prisma), getTrialCourses(prisma)]);

  return (
    <>
      <section className="border-b bg-linear-to-br from-primary/20 via-background to-brand-orange/35">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 lg:grid-cols-[1fr_1.1fr] lg:py-20">
          <div className="flex flex-col justify-center gap-6">
            <Badge variant="secondary" className="border-brand-orange/30 bg-accent text-sm text-accent-foreground">Usia 4–17 tahun · Scratch · MRT · Huna · Sensor Set MRT</Badge>
            <h1 className="text-4xl font-extrabold tracking-tight text-balance sm:text-5xl">
              Saatnya Anak Jadi <span className="text-primary">Creator Teknologi</span>{" "}
              <span className="text-brand-orange">Masa Depan!</span>
            </h1>
            <p className="max-w-prose text-lg text-muted-foreground">
              Melalui <span className="font-semibold text-brand-orange">FREE TRIAL RACER ROBOTIC</span>, anak-anak bisa
              merasakan serunya belajar Robotics, Coding, dan Engineering secara langsung dengan metode belajar yang
              interaktif, kreatif, dan menyenangkan.
            </p>
            <ul className="grid gap-2 text-sm sm:text-base">
              <li>🤖 Merakit dan membangun robot sendiri</li>
              <li>💻 Belajar dasar coding dan programming</li>
              <li>🧠 Melatih logika, kreativitas, dan problem solving</li>
              <li>🏆 Mempersiapkan anak menghadapi kompetisi robotik nasional dan internasional</li>
            </ul>
          </div>
          <div id="free-trial" className="scroll-mt-20">
            <TrialBookingFlow
              branches={branches}
              courses={courses.map((c) => ({ id: c.id, name: c.name, minAge: c.minAge, maxAge: c.maxAge }))}
            />
          </div>
        </div>
      </section>

      <section id="kelas" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-16">
        <h2 className="text-2xl font-bold tracking-tight">Pilihan kelas</h2>
        <p className="mt-1 text-muted-foreground">Setiap jalur punya level bertingkat dan proyek nyata.</p>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {courses.map((course) => {
            const meta = TRACK_META[course.track] ?? TRACK_META.ROBOTICS!;
            const Icon = meta.icon;
            return (
              <article key={course.id} className="flex flex-col gap-3 rounded-xl border bg-card p-5 shadow-sm">
                <span className="grid size-10 place-items-center rounded-lg bg-accent text-accent-foreground">
                  <Icon className="size-5" />
                </span>
                <div>
                  <h3 className="font-semibold">{course.name}</h3>
                  <p className="text-xs text-muted-foreground">
                    {meta.label} · {course.minAge}–{course.maxAge} tahun
                  </p>
                </div>
                {course.description ? (
                  <p className="line-clamp-3 text-sm text-muted-foreground">{course.description}</p>
                ) : null}
              </article>
            );
          })}
        </div>
      </section>
    </>
  );
}
