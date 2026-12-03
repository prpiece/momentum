-- The profile picture goes to friends (D398). The app keeps it as a 128px JPEG data URL (AvatarPicker),
-- about 5–15 KB, so the profile stores that string itself; the friend, share and comment functions already
-- return `avatar`. Only image data URLs, so a client can't plant a link others' apps would fetch.
alter table public.profiles drop constraint profiles_avatar_check;
alter table public.profiles add constraint profiles_avatar_check
  check (avatar is null or (char_length(avatar) <= 60000 and avatar ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$'));
