import type { Metadata } from "next";
import { TapExam } from "@/components/exam/TapExam";

export const metadata: Metadata = { title: "Finger tapping test · MotorPrint" };

export default function TestPage() {
  return (
    <div className="flex flex-col gap-6 pt-4">
      <div className="flex max-w-2xl flex-col gap-2">
        <h1 className="text-3xl font-extrabold sm:text-4xl">Finger tapping test</h1>
        <p className="text-lg text-slate">
          Tap your index finger and thumb together for 10 seconds while MotorPrint counts each tap. Your camera picture is
          processed on this device and is never recorded.
        </p>
      </div>
      <TapExam />
    </div>
  );
}
