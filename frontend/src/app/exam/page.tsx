import type { Metadata } from "next";
import { ExamIntro } from "@/components/exam/ExamIntro";
import { FullExam } from "@/components/exam/FullExam";

export const metadata: Metadata = { title: "Full movement check · MotorPrint" };

export default function ExamPage() {
  return (
    <div className="flex flex-col gap-8">
      <ExamIntro />
      <FullExam />
    </div>
  );
}
