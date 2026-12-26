import type { Metadata } from "next";
import { TapExam } from "@/components/exam/TapExam";
import { TestIntro } from "@/components/exam/TestIntro";

export const metadata: Metadata = { title: "Finger tapping test · MotorPrint" };

export default function TestPage() {
  return (
    <div className="flex flex-col gap-8">
      <TestIntro />
      <TapExam />
    </div>
  );
}
