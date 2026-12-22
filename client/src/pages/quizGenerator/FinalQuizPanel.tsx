// "Final test": placeholder. Generation and storage come later with a separate database.
import { X } from 'lucide-react';
import { QuizKindEmblem } from './QuizKindBadge';

export default function FinalQuizPanel({ onClose }: { onClose: () => void }) {
  return (
    <section className="bg-white dark:bg-gray-800 rounded-3xl border dark:border-gray-700 shadow-sm p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <QuizKindEmblem kind="final" />
          <div>
            <h2 className="text-[10px] font-black uppercase tracking-widest text-[#1E6FFF] dark:text-[#8AB4FF]">
              Final test
            </h2>
            <p className="text-sm font-semibold text-gray-800 dark:text-gray-100 mt-2">
              Coming soon
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
              A final test will cover several topics of the course. Here you will choose the topics
              and how many questions each one gets.
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          aria-label="Close"
          className="p-1.5 rounded-full text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700"
        >
          <X size={16} />
        </button>
      </div>
    </section>
  );
}
