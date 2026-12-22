// Colors and icons of the two kinds of tests.
// Purple is the quiz color already used in the quiz editor; blue is the CampNode brand blue.
import { Brain, GraduationCap } from 'lucide-react';

export type QuizKind = 'topic' | 'final';

export const QUIZ_KIND_STYLE: Record<
  QuizKind,
  {
    label: string;
    Icon: typeof Brain;
    tint: string;
    solid: string;
    border: string;
    text: string;
  }
> = {
  topic: {
    label: 'Topic test',
    Icon: Brain,
    tint: 'bg-purple-500/10 dark:bg-purple-400/15',
    solid: 'bg-purple-600 text-white',
    border: 'border-purple-500 dark:border-purple-400',
    text: 'text-purple-700 dark:text-purple-300',
  },
  final: {
    label: 'Final test',
    Icon: GraduationCap,
    tint: 'bg-[#1E6FFF]/10 dark:bg-[#1E6FFF]/20',
    solid: 'bg-[#1E6FFF] text-white',
    border: 'border-[#1E6FFF] dark:border-[#6EA0FF]',
    text: 'text-[#1E6FFF] dark:text-[#8AB4FF]',
  },
};
