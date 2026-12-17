import {
  Apple, Banana, Bean, Beef, Beer, CakeSlice, Carrot, Cherry, ChefHat, Citrus, Coffee, Cookie, Croissant, CupSoda, Donut, Drumstick,
  EggFried, Fish, GlassWater, Grape, Hamburger, IceCream, Martini, Milk, Nut, Pizza, Popcorn, Salad, Sandwich, Soup, Utensils, Wheat, Wine,
  type LucideIcon,
} from 'lucide-react';

// First match wins, so specific words come before general ones ("peanut butter" → nut before "butter").
const RULES: [RegExp, LucideIcon][] = [
  [/ice ?cream|gelato|kulfi/, IceCream],
  [/donut|doughnut/, Donut],
  [/cake|brownie|dessert|pudding|chocolate|sweet|halwa|ladoo|laddu|jalebi/, CakeSlice],
  [/cookie|biscuit/, Cookie],
  [/popcorn|chips|crisps|nachos/, Popcorn],
  [/beer/, Beer],
  [/wine/, Wine],
  [/cocktail|martini|vodka|whisky|rum/, Martini],
  [/shake|whey|protein|smoothie|juice|soda|cola|lassi/, CupSoda],
  [/coffee|latte|espresso|cappuccino|tea|chai|matcha/, Coffee],
  [/water/, GlassWater],
  [/egg|omelet|omelette/, EggFried],
  [/chicken|turkey|wings|drumstick|tikka|tandoori/, Drumstick],
  [/fish|salmon|tuna|shrimp|prawn|cod|sardine|seafood/, Fish],
  [/burger/, Hamburger],
  [/pizza/, Pizza],
  [/sandwich|wrap|sub\b|burrito|taco|roll/, Sandwich],
  [/steak|beef|mutton|lamb|pork|bacon|sausage|keema/, Beef],
  [/soup|dal|daal|curry|stew|chili|ramen|sambar|rasam/, Soup],
  [/pasta|noodle|spaghetti|macaroni|biryani|pulao|fried rice/, ChefHat],
  [/peanut|almond|cashew|walnut|pistachio|nut|seed|trail mix/, Nut],
  [/bean|lentil|chickpea|rajma|chana|tofu|edamame|hummus/, Bean],
  [/salad|greens|spinach|broccoli|kale|veg|cucumber|lettuce|sabzi/, Salad],
  [/potato|fries|carrot|sweet potato|beet/, Carrot],
  [/croissant|muffin|pastry|pancake|waffle|bagel/, Croissant],
  [/milk|yogurt|yoghurt|curd|cheese|paneer|cottage|kefir|skyr|dahi/, Milk],
  [/banana/, Banana],
  [/berr|cherry|cherries/, Cherry],
  [/grape/, Grape],
  [/orange|lemon|lime|citrus|grapefruit/, Citrus],
  [/apple|fruit|mango|melon|pineapple|papaya|pear|peach|kiwi/, Apple],
  [/rice|oat|oatmeal|cereal|granola|quinoa|grain|bread|toast|roti|chapati|naan|paratha|dosa|idli|poha|upma/, Wheat],
];

export function foodIconFor(name: string): LucideIcon {
  const n = name.toLowerCase();
  return RULES.find(([re]) => re.test(n))?.[1] ?? Utensils;
}

/** Glass tile with a lime food icon matched from the food's name (one consistent style for every food). */
export function FoodIcon({ name, size = 42 }: { name: string; size?: number }) {
  const Icon = foodIconFor(name);
  return (
    <div
      className="shrink-0 rounded-[14px] border border-primary/20 text-primary flex items-center justify-center bg-[linear-gradient(145deg,rgb(var(--c-primary)/0.22),rgb(var(--c-primary)/0.05))] shadow-[inset_0_1px_0_rgb(255_255_255/0.08)]"
      style={{ width: size, height: size }}
    >
      <Icon size={size * 0.5} strokeWidth={2} />
    </div>
  );
}
