import { BicepsFlexed, Dumbbell, Footprints, HeartPulse, PersonStanding, Target, type LucideIcon } from 'lucide-react';

const ICON: Record<string, LucideIcon> = {
  biceps: BicepsFlexed, triceps: BicepsFlexed, forearms: BicepsFlexed,
  chest: Dumbbell, back: Dumbbell, shoulders: Dumbbell,
  quads: Footprints, hamstrings: Footprints, glutes: Footprints, calves: Footprints,
  core: Target, cardio: HeartPulse, full_body: PersonStanding,
};
export const muscleIcon = (m?: string): LucideIcon => (m && ICON[m]) || Dumbbell;

/** Lime gradient tile (AI coach card style) with the muscle group's icon. */
export function MuscleTile({ muscle, size = 52 }: { muscle?: string; size?: number }) {
  const Icon = muscleIcon(muscle);
  return (
    <div
      className="shrink-0 rounded-[17px] text-[#11180A] flex items-center justify-center bg-[linear-gradient(135deg,#F1FFC4_0%,#D9FA79_45%,#B4E43A_100%)] shadow-[0_10px_24px_-10px_rgb(200_246_70/0.7),inset_0_1px_0_rgb(255_255_255/0.7)]"
      style={{ width: size, height: size }}
    >
      <Icon size={size * 0.48} strokeWidth={2.2} />
    </div>
  );
}
