// Read-only view of quiz questions with the correct answers marked.
import { Check } from 'lucide-react';

function correctOptionIndices(question: any): number[] {
  if (question.type === 'multiple_select') {
    return Array.isArray(question.correctIndices) ? question.correctIndices : [];
  }
  return [Number(question.correctIndex ?? 0)];
}

function renderAnswers(question: any) {
  const type = question.type || 'multiple_choice';

  if (type === 'multiple_choice' || type === 'multiple_select') {
    const correct = correctOptionIndices(question);
    const options: string[] = Array.isArray(question.options) ? question.options : [];
    return (
      <ul className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        {options.map((option, index) => {
          const isCorrect = correct.includes(index);
          return (
            <li
              key={index}
              className={`flex items-start gap-2 rounded-lg border px-3 py-1.5 text-xs ${
                isCorrect
                  ? 'border-green-300 bg-green-50 text-green-800 dark:border-green-800 dark:bg-green-950/30 dark:text-green-300'
                  : 'border-gray-200 text-gray-600 dark:border-gray-700 dark:text-gray-300'
              }`}
            >
              <span className="font-black">{String.fromCharCode(65 + index)}</span>
              <span className="flex-1 break-words">{option}</span>
              {isCorrect && <Check size={14} className="shrink-0" />}
            </li>
          );
        })}
      </ul>
    );
  }

  if (type === 'true_false') {
    return (
      <p className="mt-2 text-xs font-bold text-green-700 dark:text-green-300">
        Correct answer: {question.correctAnswer ? 'True' : 'False'}
      </p>
    );
  }

  if (type === 'reorder') {
    const items: string[] = Array.isArray(question.items) ? question.items : [];
    const order: number[] = Array.isArray(question.correctOrder) ? question.correctOrder : [];
    return (
      <ol className="mt-2 list-decimal pl-5 text-xs text-gray-600 dark:text-gray-300">
        {order.map((itemIndex) => (
          <li key={itemIndex}>{items[itemIndex]}</li>
        ))}
      </ol>
    );
  }

  if (type === 'open_answer') {
    const accepted: string[] = Array.isArray(question.acceptedAnswers)
      ? question.acceptedAnswers
      : [];
    return (
      <p className="mt-2 text-xs text-green-700 dark:text-green-300">
        Accepted answers: {accepted.join(', ')}
      </p>
    );
  }

  return null;
}

export default function QuizPreview({ questions }: { questions: any[] }) {
  if (questions.length === 0) {
    return <p className="text-xs text-gray-400">No questions.</p>;
  }

  return (
    <ol className="space-y-3">
      {questions.map((question, index) => (
        <li
          key={index}
          className="rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900/40 p-4"
        >
          <div className="flex items-start gap-3">
            <span className="w-6 h-6 shrink-0 rounded-md bg-purple-600 text-white text-xs font-black flex items-center justify-center">
              {index + 1}
            </span>
            <div className="flex-1 min-w-0">
              <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">
                {(question.type || 'multiple_choice').replace('_', ' ')}
              </p>
              <p className="text-sm font-semibold text-gray-800 dark:text-gray-100 break-words">
                {question.question}
              </p>
              {renderAnswers(question)}
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}
