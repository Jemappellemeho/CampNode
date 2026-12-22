// Colored emblems for the two kinds of tests, used on the Tests page and in the topic list.
import { QUIZ_KIND_STYLE, type QuizKind } from './quizKindStyle';

// Square emblem with the icon, e.g. at the start of a list row or a mode card.
export function QuizKindEmblem({
  kind,
  size = 'md',
}: {
  kind: QuizKind;
  size?: 'sm' | 'md' | 'lg';
}) {
  const { Icon, solid } = QUIZ_KIND_STYLE[kind];
  const box =
    size === 'lg'
      ? 'w-12 h-12 rounded-2xl'
      : size === 'sm'
        ? 'w-7 h-7 rounded-lg'
        : 'w-9 h-9 rounded-xl';
  const icon = size === 'lg' ? 24 : size === 'sm' ? 14 : 18;
  return (
    <span className={`${box} ${solid} shrink-0 flex items-center justify-center shadow-sm`}>
      <Icon size={icon} />
    </span>
  );
}

// Small pill with icon and text, e.g. "Quiz" next to a topic name.
export function QuizKindPill({ kind, label }: { kind: QuizKind; label?: string }) {
  const { Icon, tint, text } = QUIZ_KIND_STYLE[kind];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider ${tint} ${text}`}
    >
      <Icon size={11} />
      {label ?? QUIZ_KIND_STYLE[kind].label}
    </span>
  );
}
