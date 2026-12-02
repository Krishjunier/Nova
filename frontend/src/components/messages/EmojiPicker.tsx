'use client';

import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Search, Smile, Heart, Coffee, Activity, Rocket, Zap } from 'lucide-react';

interface EmojiPickerProps {
  onSelect: (emoji: string) => void;
  onClose?: () => void;
  toggleRef?: React.RefObject<HTMLElement | null>;
  className?: string;
}

interface EmojiEntry {
  char: string;
  keywords: string;
}

const EMOJI_CATEGORIES: {
  id: string;
  name: string;
  icon: React.ComponentType<{ className?: string }>;
  emojis: EmojiEntry[];
}[] = [
  {
    id: 'smileys',
    name: 'Smileys',
    icon: Smile,
    emojis: [
      { char: '😀', keywords: 'grinning smile happy face' },
      { char: '😃', keywords: 'smiley happy smile joy' },
      { char: '😄', keywords: 'smile happy laugh grin' },
      { char: '😁', keywords: 'grin beam smile teeth' },
      { char: '😆', keywords: 'laughing satisfied haha' },
      { char: '😅', keywords: 'sweat smile nervous relief' },
      { char: '🤣', keywords: 'rofl laughing floor cry' },
      { char: '😂', keywords: 'joy tears laughing lol' },
      { char: '🙂', keywords: 'slightly smiling mild' },
      { char: '🙃', keywords: 'upside down silly' },
      { char: '😉', keywords: 'wink flirt' },
      { char: '😊', keywords: 'blush smile warm happy' },
      { char: '😇', keywords: 'angel halo innocent' },
      { char: '🥰', keywords: 'love hearts smiling adore' },
      { char: '😍', keywords: 'heart eyes love crush' },
      { char: '🤩', keywords: 'star struck excited wow' },
      { char: '😘', keywords: 'kiss blowing love' },
      { char: '😗', keywords: 'kissing' },
      { char: '😋', keywords: 'yum delicious tongue' },
      { char: '😛', keywords: 'tongue out playful' },
      { char: '😜', keywords: 'wink tongue crazy' },
      { char: '🤪', keywords: 'zany wacky goofy' },
      { char: '😝', keywords: 'squinting tongue' },
      { char: '🤑', keywords: 'money rich dollar' },
      { char: '🤗', keywords: 'hug hugging warm' },
      { char: '🤭', keywords: 'giggle oops hand mouth' },
      { char: '🤫', keywords: 'shh quiet secret' },
      { char: '🤔', keywords: 'thinking hmm wonder' },
      { char: '🤐', keywords: 'zipper mouth silent' },
      { char: '🤨', keywords: 'raised eyebrow skeptical' },
      { char: '😐', keywords: 'neutral meh' },
      { char: '😑', keywords: 'expressionless blank' },
      { char: '😶', keywords: 'no mouth silent' },
      { char: '😏', keywords: 'smirk smug' },
      { char: '😒', keywords: 'unamused annoyed' },
      { char: '🙄', keywords: 'eye roll whatever' },
      { char: '😬', keywords: 'grimace awkward' },
      { char: '🤥', keywords: 'lying pinocchio' },
      { char: '😌', keywords: 'relieved calm peace' },
      { char: '😔', keywords: 'pensive sad' },
      { char: '😪', keywords: 'sleepy tired' },
      { char: '🤤', keywords: 'drooling' },
      { char: '😴', keywords: 'sleeping zzz tired' },
      { char: '😷', keywords: 'mask sick' },
      { char: '🤒', keywords: 'thermometer fever sick' },
      { char: '🤕', keywords: 'bandage hurt' },
      { char: '🤢', keywords: 'nauseated sick' },
      { char: '🤮', keywords: 'vomit sick' },
      { char: '🥵', keywords: 'hot heat sweat' },
      { char: '🥶', keywords: 'cold freezing ice' },
      { char: '🥴', keywords: 'woozy dizzy' },
      { char: '😵', keywords: 'dizzy knocked out' },
      { char: '🤯', keywords: 'mind blown exploding' },
      { char: '🤠', keywords: 'cowboy hat' },
      { char: '🥳', keywords: 'party celebrate birthday' },
      { char: '🥸', keywords: 'disguise glasses mustache' },
      { char: '😎', keywords: 'cool sunglasses' },
      { char: '🤓', keywords: 'nerd glasses geek' },
      { char: '🧐', keywords: 'monocle inspect' },
      { char: '😢', keywords: 'cry sad tear' },
      { char: '😮', keywords: 'open mouth surprised wow' },
    ],
  },
  {
    id: 'gestures',
    name: 'Hands',
    icon: Activity,
    emojis: [
      { char: '👋', keywords: 'wave hello hi bye' },
      { char: '🤚', keywords: 'raised back hand' },
      { char: '🖐️', keywords: 'hand fingers five' },
      { char: '✋', keywords: 'stop high five hand' },
      { char: '🖖', keywords: 'vulcan spock' },
      { char: '👌', keywords: 'ok okay perfect' },
      { char: '🤌', keywords: 'pinched fingers italian' },
      { char: '🤏', keywords: 'pinching small tiny' },
      { char: '✌️', keywords: 'peace victory two' },
      { char: '🤞', keywords: 'crossed fingers luck' },
      { char: '🤟', keywords: 'love you gesture' },
      { char: '🤘', keywords: 'rock on horns' },
      { char: '🤙', keywords: 'call me shaka' },
      { char: '👈', keywords: 'point left' },
      { char: '👉', keywords: 'point right' },
      { char: '👆', keywords: 'point up' },
      { char: '👇', keywords: 'point down' },
      { char: '☝️', keywords: 'index up one' },
      { char: '👍', keywords: 'thumbs up like approve good yes' },
      { char: '👎', keywords: 'thumbs down dislike bad no' },
      { char: '✊', keywords: 'fist power' },
      { char: '👊', keywords: 'punch bump fist' },
      { char: '🤛', keywords: 'left fist' },
      { char: '🤜', keywords: 'right fist' },
      { char: '👏', keywords: 'clap applause bravo' },
      { char: '🙌', keywords: 'celebrate hands up hooray' },
      { char: '👐', keywords: 'open hands' },
      { char: '🤲', keywords: 'palms up' },
      { char: '🤝', keywords: 'handshake deal agree' },
      { char: '🙏', keywords: 'pray please thank you thanks' },
      { char: '✍️', keywords: 'writing pen' },
      { char: '💅', keywords: 'nail polish' },
      { char: '🤳', keywords: 'selfie phone' },
      { char: '💪', keywords: 'muscle strong flex gym' },
      { char: '🦾', keywords: 'mechanical arm robot' },
    ],
  },
  {
    id: 'hearts',
    name: 'Hearts & Symbols',
    icon: Heart,
    emojis: [
      { char: '❤️', keywords: 'red heart love' },
      { char: '🧡', keywords: 'orange heart' },
      { char: '💛', keywords: 'yellow heart' },
      { char: '💚', keywords: 'green heart' },
      { char: '💙', keywords: 'blue heart' },
      { char: '💜', keywords: 'purple heart nova' },
      { char: '🖤', keywords: 'black heart' },
      { char: '🤍', keywords: 'white heart' },
      { char: '🤎', keywords: 'brown heart' },
      { char: '💔', keywords: 'broken heart sad' },
      { char: '❣️', keywords: 'heart exclamation' },
      { char: '💕', keywords: 'two hearts love' },
      { char: '💞', keywords: 'revolving hearts' },
      { char: '💓', keywords: 'beating heart' },
      { char: '💗', keywords: 'growing heart' },
      { char: '💖', keywords: 'sparkling heart' },
      { char: '💘', keywords: 'cupid arrow heart' },
      { char: '💝', keywords: 'gift heart ribbon' },
      { char: '💟', keywords: 'heart decoration' },
      { char: '🔥', keywords: 'fire flame hot lit' },
      { char: '✨', keywords: 'sparkles magic stars shiny' },
      { char: '🌟', keywords: 'glowing star' },
      { char: '💫', keywords: 'dizzy star shooting' },
      { char: '💥', keywords: 'boom collision explosion' },
      { char: '💯', keywords: '100 hundred perfect score' },
      { char: '⚡', keywords: 'lightning bolt zap fast energy' },
      { char: '🎉', keywords: 'tada party confetti celebrate' },
      { char: '🎊', keywords: 'confetti ball party' },
      { char: '🎁', keywords: 'gift present box' },
      { char: '🏆', keywords: 'trophy winner award' },
      { char: '🥇', keywords: 'gold medal first' },
      { char: '🥈', keywords: 'silver medal second' },
      { char: '🥉', keywords: 'bronze medal third' },
      { char: '⭐', keywords: 'star favorite' },
      { char: '🌈', keywords: 'rainbow pride' },
      { char: '☀️', keywords: 'sun sunny bright' },
      { char: '🌙', keywords: 'moon night crescent' },
      { char: '☁️', keywords: 'cloud weather' },
      { char: '❄️', keywords: 'snowflake cold winter' },
      { char: '💡', keywords: 'bulb idea light' },
    ],
  },
  {
    id: 'tech',
    name: 'Tech & Travel',
    icon: Rocket,
    emojis: [
      { char: '🚀', keywords: 'rocket launch space ship' },
      { char: '🛸', keywords: 'ufo alien space' },
      { char: '🛰️', keywords: 'satellite space' },
      { char: '🤖', keywords: 'robot ai bot' },
      { char: '💻', keywords: 'laptop computer code dev' },
      { char: '🖥️', keywords: 'desktop monitor screen' },
      { char: '📱', keywords: 'phone mobile iphone' },
      { char: '⌚', keywords: 'watch time' },
      { char: '📷', keywords: 'camera photo' },
      { char: '📸', keywords: 'camera flash' },
      { char: '🎥', keywords: 'video movie camera' },
      { char: '🎙️', keywords: 'mic podcast audio' },
      { char: '🎧', keywords: 'headphones music audio' },
      { char: '🎮', keywords: 'game controller gaming' },
      { char: '🕹️', keywords: 'joystick arcade' },
      { char: '🔮', keywords: 'crystal ball magic' },
      { char: '🚗', keywords: 'car drive' },
      { char: '🏎️', keywords: 'race car fast' },
      { char: '✈️', keywords: 'airplane flight travel' },
      { char: '⛵', keywords: 'sailboat sea' },
      { char: '🚲', keywords: 'bike bicycle' },
      { char: '🛴', keywords: 'scooter' },
      { char: '🛵', keywords: 'motor scooter' },
      { char: '🚁', keywords: 'helicopter' },
      { char: '🚂', keywords: 'train locomotive' },
      { char: '🚇', keywords: 'metro subway' },
      { char: '🏰', keywords: 'castle' },
      { char: '🗽', keywords: 'statue liberty nyc' },
      { char: '🗼', keywords: 'tower tokyo' },
      { char: '🌐', keywords: 'globe world web internet' },
    ],
  },
  {
    id: 'food',
    name: 'Food & Drink',
    icon: Coffee,
    emojis: [
      { char: '☕', keywords: 'coffee cafe morning espresso' },
      { char: '🍵', keywords: 'tea matcha green' },
      { char: '🧋', keywords: 'boba bubble tea' },
      { char: '🥤', keywords: 'cup soda drink' },
      { char: '🍺', keywords: 'beer mug drink' },
      { char: '🍻', keywords: 'beers cheers' },
      { char: '🍷', keywords: 'wine glass' },
      { char: '🍸', keywords: 'cocktail martini' },
      { char: '🍹', keywords: 'tropical drink' },
      { char: '🍕', keywords: 'pizza slice food' },
      { char: '🍔', keywords: 'burger hamburger' },
      { char: '🍟', keywords: 'fries' },
      { char: '🌭', keywords: 'hotdog' },
      { char: '🍿', keywords: 'popcorn movie' },
      { char: '🥪', keywords: 'sandwich' },
      { char: '🌮', keywords: 'taco' },
      { char: '🌯', keywords: 'burrito' },
      { char: '🍣', keywords: 'sushi' },
      { char: '🍱', keywords: 'bento' },
      { char: '🍜', keywords: 'ramen noodles' },
      { char: '🍝', keywords: 'pasta spaghetti' },
      { char: '🥩', keywords: 'steak meat' },
      { char: '🍗', keywords: 'chicken leg' },
      { char: '🍩', keywords: 'donut doughnut' },
      { char: '🍪', keywords: 'cookie' },
      { char: '🎂', keywords: 'cake birthday' },
      { char: '🍰', keywords: 'cake slice dessert' },
      { char: '🧁', keywords: 'cupcake' },
      { char: '🍫', keywords: 'chocolate' },
      { char: '🍬', keywords: 'candy' },
    ],
  },
  {
    id: 'animals',
    name: 'Animals & Nature',
    icon: Zap,
    emojis: [
      { char: '🐶', keywords: 'dog puppy pet' },
      { char: '🐱', keywords: 'cat kitty pet' },
      { char: '🐭', keywords: 'mouse' },
      { char: '🐹', keywords: 'hamster' },
      { char: '🐰', keywords: 'rabbit bunny' },
      { char: '🦊', keywords: 'fox' },
      { char: '🐻', keywords: 'bear' },
      { char: '🐼', keywords: 'panda' },
      { char: '🐨', keywords: 'koala' },
      { char: '🐯', keywords: 'tiger' },
      { char: '🦁', keywords: 'lion' },
      { char: '🐮', keywords: 'cow' },
      { char: '🐷', keywords: 'pig' },
      { char: '🐸', keywords: 'frog' },
      { char: '🐵', keywords: 'monkey' },
      { char: '🐔', keywords: 'chicken' },
      { char: '🐧', keywords: 'penguin' },
      { char: '🐦', keywords: 'bird' },
      { char: '🦅', keywords: 'eagle' },
      { char: '🦉', keywords: 'owl' },
      { char: '🐺', keywords: 'wolf' },
      { char: '🐗', keywords: 'boar' },
      { char: '🐴', keywords: 'horse' },
      { char: '🦄', keywords: 'unicorn magic' },
      { char: '🐝', keywords: 'bee honey' },
      { char: '🦋', keywords: 'butterfly' },
      { char: '🐙', keywords: 'octopus' },
      { char: '🦈', keywords: 'shark' },
      { char: '🐬', keywords: 'dolphin' },
      { char: '🐳', keywords: 'whale ocean' },
    ],
  },
];

export const EmojiPicker: React.FC<EmojiPickerProps> = ({
  onSelect,
  onClose,
  toggleRef,
  className = '',
}) => {
  const [activeCategory, setActiveCategory] = useState('smileys');
  const [search, setSearch] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Escape key & outside-click dismissal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setSearch('');
        onClose?.();
      }
    };

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (containerRef.current && containerRef.current.contains(target)) {
        return;
      }
      if (toggleRef?.current && toggleRef.current.contains(target)) {
        return;
      }
      setSearch('');
      onClose?.();
    };

    window.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('mousedown', handleMouseDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('mousedown', handleMouseDown);
    };
  }, [onClose, toggleRef]);

  const filteredEmojis = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return null;
    const all = EMOJI_CATEGORIES.flatMap((c) => c.emojis);
    return all.filter(
      (item) => item.char.includes(q) || item.keywords.toLowerCase().includes(q)
    );
  }, [search]);

  const currentCategoryObj = useMemo(
    () => EMOJI_CATEGORIES.find((c) => c.id === activeCategory) || EMOJI_CATEGORIES[0],
    [activeCategory]
  );

  const displayedEmojis = filteredEmojis || currentCategoryObj.emojis;

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-label="Emoji picker"
      onClick={(e) => e.stopPropagation()}
      className={`flex flex-col bg-card border border-border rounded-2xl shadow-xl overflow-hidden w-80 max-w-full ${className}`}
    >
      {/* Search Input */}
      <div className="p-2.5 border-b border-border/60 bg-secondary/30">
        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 absolute left-2.5 text-muted-foreground pointer-events-none" />
          <input
            ref={searchInputRef}
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search emojis (e.g. fire, smile, rocket)..."
            aria-label="Search emojis"
            autoFocus
            className="w-full bg-background border border-border/80 rounded-full pl-8 pr-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary"
          />
        </div>
      </div>

      {/* Category Tabs */}
      {!search.trim() && (
        <div className="flex items-center justify-around px-1 py-1.5 border-b border-border/40 bg-secondary/15">
          {EMOJI_CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            const isActive = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-primary/15 text-primary'
                    : 'text-muted-foreground hover:text-foreground hover:bg-secondary/40'
                }`}
                title={cat.name}
                aria-label={cat.name}
              >
                <Icon className="w-4 h-4" />
              </button>
            );
          })}
        </div>
      )}

      {/* Emojis Grid Scroll Area */}
      {displayedEmojis.length === 0 ? (
        <div className="p-6 text-center text-xs text-muted-foreground">
          No emojis found for &quot;{search.trim()}&quot;
        </div>
      ) : (
        <div className="p-3 max-h-56 overflow-y-auto grid grid-cols-7 gap-1.5 text-center">
          {displayedEmojis.map((item, index) => (
            <button
              key={`${item.char}-${index}`}
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onSelect(item.char);
              }}
              title={item.keywords.split(' ')[0]}
              className="p-1.5 rounded-lg text-xl hover:scale-125 hover:bg-secondary/60 active:scale-95 transition-transform cursor-pointer"
            >
              {item.char}
            </button>
          ))}
        </div>
      )}

      {/* Footer Category Label */}
      <div className="px-3 py-1.5 bg-secondary/20 border-t border-border/40 text-[10px] text-muted-foreground font-medium flex items-center justify-between">
        <span>
          {search.trim() ? `Search Results (${displayedEmojis.length})` : currentCategoryObj.name}
        </span>
        <span className="text-primary font-semibold">ESC to close</span>
      </div>
    </div>
  );
};
