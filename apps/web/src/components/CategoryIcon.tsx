import Image from "next/image";
import {
  Backpack,
  BatteryCharging,
  Bike,
  Bot,
  Cable,
  Camera,
  Car,
  CircleDot,
  Cpu,
  Crown,
  Dices,
  Disc3,
  Dumbbell,
  Flag,
  Flame,
  Footprints,
  Gamepad2,
  Gift,
  Glasses,
  Goal,
  Hand,
  HardHat,
  Headphones,
  Joystick,
  Keyboard,
  Laptop,
  Lightbulb,
  Medal,
  Mic,
  Monitor,
  Mouse,
  Package,
  Plane,
  Puzzle,
  Rocket,
  Sailboat,
  Shirt,
  Smartphone,
  Sparkles,
  Speaker,
  Star,
  Tag,
  ToyBrick,
  TrainFront,
  Trophy,
  Truck,
  Tv,
  Usb,
  Volleyball,
  Watch,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import type { CategoryItem } from "@/lib/api";
import { cn } from "@/lib/cn";
import { optimizeCloudinaryImage } from "@/lib/images";

/**
 * Ready-made category icons. The key is what a category stores, so renaming
 * one drops it from the categories already using it.
 */
export const CATEGORY_ICONS: Record<string, { label: string; Icon: LucideIcon }> = {
  car: { label: "Car", Icon: Car },
  truck: { label: "Truck", Icon: Truck },
  bike: { label: "Bike", Icon: Bike },
  plane: { label: "Plane", Icon: Plane },
  boat: { label: "Boat", Icon: Sailboat },
  train: { label: "Train", Icon: TrainFront },
  rocket: { label: "Rocket", Icon: Rocket },
  robot: { label: "Robot", Icon: Bot },
  jersey: { label: "Jersey", Icon: Shirt },
  football: { label: "Football", Icon: Volleyball },
  goal: { label: "Goal", Icon: Goal },
  "race-flag": { label: "Race flag", Icon: Flag },
  helmet: { label: "Helmet", Icon: HardHat },
  trophy: { label: "Trophy", Icon: Trophy },
  medal: { label: "Medal", Icon: Medal },
  gym: { label: "Gym", Icon: Dumbbell },
  shoes: { label: "Shoes", Icon: Footprints },
  hand: { label: "Hand", Icon: Hand },
  glasses: { label: "Glasses", Icon: Glasses },
  bag: { label: "Bag", Icon: Backpack },
  watch: { label: "Watch", Icon: Watch },
  gamepad: { label: "Gamepad", Icon: Gamepad2 },
  joystick: { label: "Joystick", Icon: Joystick },
  yoyo: { label: "YoYo", Icon: CircleDot },
  disc: { label: "Disc", Icon: Disc3 },
  dice: { label: "Dice", Icon: Dices },
  puzzle: { label: "Puzzle", Icon: Puzzle },
  bricks: { label: "Bricks", Icon: ToyBrick },
  mouse: { label: "Mouse", Icon: Mouse },
  keyboard: { label: "Keyboard", Icon: Keyboard },
  headphones: { label: "Headphones", Icon: Headphones },
  mic: { label: "Microphone", Icon: Mic },
  speaker: { label: "Speaker", Icon: Speaker },
  monitor: { label: "Monitor", Icon: Monitor },
  laptop: { label: "Laptop", Icon: Laptop },
  phone: { label: "Phone", Icon: Smartphone },
  tv: { label: "TV", Icon: Tv },
  camera: { label: "Camera", Icon: Camera },
  chip: { label: "Chip", Icon: Cpu },
  battery: { label: "Battery", Icon: BatteryCharging },
  cable: { label: "Cable", Icon: Cable },
  usb: { label: "USB", Icon: Usb },
  light: { label: "Light", Icon: Lightbulb },
  tools: { label: "Tools", Icon: Wrench },
  gift: { label: "Gift", Icon: Gift },
  tag: { label: "Offer", Icon: Tag },
  fire: { label: "Hot", Icon: Flame },
  star: { label: "Star", Icon: Star },
  sparkles: { label: "New", Icon: Sparkles },
  crown: { label: "Premium", Icon: Crown },
  box: { label: "Box", Icon: Package },
};

/** An uploaded or linked icon, as opposed to the name of a ready-made one. */
export function isIconImage(icon: string) {
  return /^(https?:\/\/|\/)/i.test(icon);
}

/**
 * A category's round picture: its icon if it has one, else its photo, else the
 * first letter of its name.
 */
export function CategoryIcon({
  category,
  className,
}: {
  category: Pick<CategoryItem, "name" | "icon" | "image">;
  /** Sets the size, as h-… w-…. */
  className?: string;
}) {
  const icon = category.icon?.trim() ?? "";
  const photo = category.image?.trim() ?? "";
  const readyMade = Object.hasOwn(CATEGORY_ICONS, icon) ? CATEGORY_ICONS[icon].Icon : null;
  const picture = readyMade ? "" : isIconImage(icon) ? icon : photo;

  return (
    <span
      aria-hidden
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-bg-soft text-foreground",
        className,
      )}
    >
      {readyMade ? (
        <CategoryGlyph Icon={readyMade} />
      ) : picture ? (
        // Unoptimized: the link may be on any site, and next/image refuses
        // hosts it was not told about. Cloudinary does its own resizing.
        <Image
          src={optimizeCloudinaryImage(picture, "f_auto,q_auto,c_fill,g_auto,w_192,h_192")}
          alt=""
          fill
          unoptimized
          className="object-cover"
        />
      ) : (
        <span className="text-xl font-semibold text-fg-soft">
          {category.name.trim().charAt(0).toUpperCase()}
        </span>
      )}
    </span>
  );
}

/** A line icon, scaled to the circle it sits in. */
export function CategoryGlyph({ Icon }: { Icon: LucideIcon }) {
  return <Icon className="h-[44%] w-[44%]" strokeWidth={1.6} />;
}
