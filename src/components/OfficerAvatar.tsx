import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { safeHttpsUrl } from '@/lib/officers/url';

function initials(email: string, name?: string | null) {
  const words = (name?.trim() || email.split('@')[0]).split(/[\s._-]+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[words.length - 1][0] : words[0]?.slice(0, 2) || 'R').toUpperCase();
}

export default function OfficerAvatar({
  email,
  name,
  image,
  size = 'default',
}: {
  email: string;
  name?: string | null;
  image?: string | null;
  size?: 'default' | 'sm' | 'lg';
}) {
  const safeImage = safeHttpsUrl(image);
  return (
    <Avatar size={size}>
      {safeImage && <AvatarImage src={safeImage} alt="" referrerPolicy="no-referrer" />}
      {/* decorative: the name or email is always shown or announced next to it */}
      <AvatarFallback aria-hidden className="bg-rcc-violet text-xs font-semibold tracking-wide text-white">
        {initials(email, name)}
      </AvatarFallback>
    </Avatar>
  );
}
