"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { tx } from "@/lib/i18n";
import { useCurrentUserName } from "@/lib/current-user";
import UserAvatar from "@/components/user-avatar";
import AvatarCropper from "@/components/avatar-cropper";
import { Modal, btn, btnGhost, card, useToast } from "@/components/study-pack-ui";
import { Avatar, PersonName, PostBody, TYPE_LABEL } from "@/components/community-ui";
import {
  COMMUNITY_ENABLED,
  agoText,
  findPerson,
  followingIds,
  friendIds,
  initials,
  personId,
  toggleFollow,
  toggleSave,
  useCommunity,
  type Person,
  type Post,
} from "@/lib/community";
import {
  BIO_MAX,
  SCHOOL_MAX,
  imageFileError,
  removeBanner,
  saveAbout,
  storageError,
  uploadAvatar,
  uploadBanner,
  useProfileMeta,
} from "@/lib/profile";

type Tab = "posts" | "friends" | "saved";

export default function ProfilePage() {
  const { id: rawId } = useParams<{ id: string }>();
  const id = String(rawId || "me");
  const router = useRouter();
  const s = useCommunity();
  const userName = useCurrentUserName();
  const meta = useProfileMeta();
  const [now] = useState(() => Date.now());
  const [tab, setTab] = useState<Tab>("posts");
  const [friendsOpen, setFriendsOpen] = useState<null | "friends" | "following">(null);
  const [editOpen, setEditOpen] = useState(false);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<"" | "banner" | "avatar">("");
  const bannerRef = useRef<HTMLInputElement>(null);
  const avatarRef = useRef<HTMLInputElement>(null);
  const [toastNode, toast] = useToast();

  // Đổi sang trang người khác thì về lại tab Bài viết
  const [shownId, setShownId] = useState(id);
  if (shownId !== id) {
    setShownId(id);
    setTab("posts");
    setFriendsOpen(null);
  }

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [id]);

  const mine = id === "me";
  const other = mine ? undefined : findPerson(id);

  if (!COMMUNITY_ENABLED) {
    return (
      <div className={`${card} mx-auto mt-10 max-w-lg p-8 text-center`}>
        <h1 className="text-[24px]">{tx("Trang cá nhân sắp ra mắt")}</h1>
      </div>
    );
  }
  if (!mine && !other) {
    return (
      <div className={`${card} mx-auto mt-10 max-w-lg p-8 text-center`}>
        <h1 className="text-[24px]">{tx("Không tìm thấy người này")}</h1>
        <Link href="/community" className={`${btnGhost} mt-4`}>
          {tx("← Về Cộng đồng")}
        </Link>
      </div>
    );
  }

  const person: Person = mine ? { name: userName, short: initials(userName), color: "#5b7fe3", me: true } : (other as Person);
  const posts = s.posts.filter((p) => personId(p.by) === id);
  const saved = mine ? s.posts.filter((p) => p.saved) : [];
  const friends = friendIds(id, s.following);
  const followingList = followingIds(id, s.following);
  const isFollowing = !mine && s.following.includes(person.name);
  const isFriend = !mine && friendIds("me", s.following).includes(id);
  const bio = mine ? meta.bio : person.bio || "";
  const school = mine ? meta.school : [person.school, person.major].filter(Boolean).join(" · ");

  function goBack() {
    if (window.history.length > 1) router.back();
    else router.push("/community");
  }

  async function onBanner(file: File | undefined) {
    if (bannerRef.current) bannerRef.current.value = "";
    const err = imageFileError(file);
    if (err) return toast(err);
    setBusy("banner");
    try {
      await uploadBanner(meta.userId, file as File);
      toast(tx("Đã cập nhật ảnh bìa"));
    } catch (e) {
      toast(storageError(e));
    } finally {
      setBusy("");
    }
  }

  function onAvatarFile(file: File | undefined) {
    if (avatarRef.current) avatarRef.current.value = "";
    const err = imageFileError(file);
    if (err) return toast(err);
    setCropFile(file as File);
  }

  async function onAvatarCropped(blob: Blob) {
    setBusy("avatar");
    try {
      await uploadAvatar(meta.userId, blob);
      setCropFile(null);
      toast(tx("Đã đổi ảnh đại diện"));
    } catch (e) {
      toast(storageError(e));
    } finally {
      setBusy("");
    }
  }

  const tabs: [Tab, string, number][] = [
    ["posts", tx("Bài viết"), posts.length],
    ["friends", tx("Bạn bè"), friends.length],
    ...(mine ? [["saved", tx("Đã lưu"), saved.length] as [Tab, string, number]] : []),
  ];

  const bannerStyle = mine
    ? meta.banner
      ? { backgroundImage: `url("${meta.banner}")` }
      : { backgroundImage: "linear-gradient(120deg,#5b7fe3 0%,#8f6be8 45%,#e0457b 100%)" }
    : { backgroundImage: `linear-gradient(120deg,${person.color},#8f6be8 60%,#f6c343)` };

  return (
    <div className="mx-auto max-w-[1000px]">
      {toastNode}
      <button
        type="button"
        onClick={goBack}
        className="mb-3.5 inline-flex h-[38px] items-center gap-1.5 rounded-xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] pl-2.5 pr-3.5 text-[13.5px] font-bold text-[var(--sp-purple-deep)] shadow-[2px_2px_0_var(--sp-purple-deep)] hover:bg-[var(--sp-lav)]"
      >
        ‹ {tx("Quay lại")}
      </button>

      <section className={`${card} overflow-hidden`}>
        <div className="relative h-[170px] bg-cover bg-center sm:h-[230px]" style={bannerStyle}>
          {mine && (
            <div className="absolute bottom-3.5 right-4 flex gap-2">
              {meta.banner && (
                <button
                  type="button"
                  disabled={busy !== ""}
                  onClick={() => void removeBanner(meta.userId).then(() => toast(tx("Đã gỡ ảnh bìa"))).catch((e) => toast(storageError(e)))}
                  className="h-9 rounded-xl border-2 border-[var(--sp-purple-deep)] bg-white/90 px-3 text-[13px] font-bold text-[#33094a]"
                >
                  {tx("Gỡ ảnh")}
                </button>
              )}
              <button
                type="button"
                disabled={busy !== ""}
                onClick={() => bannerRef.current?.click()}
                className="h-9 rounded-xl border-2 border-[var(--sp-purple-deep)] bg-white px-3 text-[13px] font-bold text-[#33094a] shadow-[2px_2px_0_var(--sp-purple-deep)] disabled:opacity-60"
              >
                {busy === "banner" ? tx("Đang tải ảnh…") : meta.banner ? tx("📷 Đổi ảnh bìa") : tx("📷 Thêm ảnh bìa")}
              </button>
              <input ref={bannerRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => void onBanner(e.target.files?.[0])} />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-end gap-5 px-6 pb-4">
          <div className="relative -mt-[64px] shrink-0 sm:-mt-[72px]">
            <div
              className="flex h-[124px] w-[124px] items-center justify-center overflow-hidden rounded-[32px] border-4 border-[var(--sp-surface)] text-[44px] font-extrabold text-white outline outline-2 outline-[var(--sp-purple-deep)] sm:h-[150px] sm:w-[150px]"
              style={{ background: mine ? "var(--sp-lav)" : person.color }}
            >
              {mine ? <UserAvatar size={150} rounded="rounded-none" className="h-full w-full" /> : person.short}
            </div>
            {mine && (
              <>
                <button
                  type="button"
                  aria-label={tx("Đổi ảnh đại diện")}
                  disabled={busy !== ""}
                  onClick={() => avatarRef.current?.click()}
                  className="absolute -right-1 bottom-1 flex h-[38px] w-[38px] items-center justify-center rounded-xl border-2 border-[var(--sp-purple-deep)] bg-[var(--sp-surface)] text-[17px] shadow-[2px_2px_0_var(--sp-purple-deep)]"
                >
                  📷
                </button>
                <input ref={avatarRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => onAvatarFile(e.target.files?.[0])} />
              </>
            )}
          </div>
          <div className="min-w-[220px] flex-1 pb-1">
            <h1 className="mt-3 font-[family-name:var(--font-sp-body)] text-[28px] font-bold leading-tight !text-[var(--sp-ink)]">{person.name}</h1>
            <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[14px] text-[var(--sp-muted)]">
              {mine ? (
                <>
                  ✉️ {meta.email}
                  <span className="rounded-full bg-[var(--sp-lav)] px-2 py-0.5 text-[11.5px] font-bold text-[var(--sp-peri-dark)]">🔒 {tx("Chỉ bạn thấy")}</span>
                </>
              ) : (
                school && <>🎓 {school}</>
              )}
            </p>
            {bio && <p className="mt-2 text-[14.5px] text-[var(--sp-text-2)]">{bio}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2 pb-1.5">
            {mine ? (
              <button type="button" className={btnGhost} onClick={() => setEditOpen(true)}>
                ✏️ {tx("Chỉnh sửa giới thiệu")}
              </button>
            ) : (
              <>
                <button type="button" className={isFollowing ? btnGhost : btn} onClick={() => toggleFollow(person.name)}>
                  {isFollowing ? `✓ ${tx("Đang theo dõi")}` : `＋ ${tx("Theo dõi")}`}
                </button>
                {isFriend && <span className="rounded-full bg-[var(--sp-lav)] px-2.5 py-1 text-[12px] font-bold text-[var(--sp-peri-dark)]">{tx("Bạn bè")}</span>}
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 border-t border-[var(--sp-line)] sm:grid-cols-4">
          {[
            [posts.length, tx("Bài viết"), () => setTab("posts")],
            [friends.length, tx("Bạn bè"), () => setFriendsOpen("friends")],
            [followingList.length, tx("Đang theo dõi"), () => setFriendsOpen("following")],
            mine
              ? [saved.length, tx("Đã lưu"), () => setTab("saved")]
              : [`🔥 ${person.streak ?? 0}`, tx("Chuỗi ngày học"), undefined],
          ].map(([n, l, fn]) => (
            <button
              key={l as string}
              type="button"
              onClick={fn as (() => void) | undefined}
              className="border-r border-[var(--sp-line)] px-2 py-3.5 text-center last:border-r-0 hover:bg-[var(--sp-surface-2)]"
            >
              <b className="block text-[22px] text-[var(--sp-purple-deep)]">{n as string | number}</b>
              <span className="text-[12.5px] font-semibold text-[var(--sp-muted)]">{l as string}</span>
            </button>
          ))}
        </div>
        <div className="flex gap-1 border-t border-[var(--sp-line)] px-4">
          {tabs.map(([k, l, n]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`h-[50px] border-b-[3px] px-4 text-[14.5px] font-bold ${tab === k ? "border-[var(--sp-peri)] text-[var(--sp-peri-dark)]" : "border-transparent text-[var(--sp-muted)]"}`}
            >
              {l} <small className="font-semibold text-[var(--sp-soft)]">{n}</small>
            </button>
          ))}
        </div>
      </section>

      <div className="mt-5 grid items-start gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
        <div className="space-y-4">
          <div className={`${card} p-4`}>
            <h3 className="mb-2.5 text-[15px] font-bold">{tx("Giới thiệu")}</h3>
            <ul className="space-y-2 text-[13.5px] text-[var(--sp-text-2)]">
              {school ? <li>🎓 {school}</li> : mine && <li className="text-[var(--sp-muted)]">🎓 {tx("Chưa thêm trường, ngành")}</li>}
              {mine && (
                <li>
                  ✉️ {meta.email}
                  <small className="block pl-6 text-[12px] text-[var(--sp-muted)]">{tx("Người khác không thấy Gmail của bạn")}</small>
                </li>
              )}
              {!mine && <li>🔥 {tx("Chuỗi học {0} ngày", [person.streak ?? 0])}</li>}
              {(mine ? meta.joined : person.joined) && <li>📅 {tx("Tham gia Starly {0}", [mine ? meta.joined : person.joined])}</li>}
            </ul>
          </div>
          <div className={`${card} p-4`}>
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold">{tx("Bạn bè")}</h3>
              <button type="button" className="text-[12.5px] font-bold text-[var(--sp-peri-dark)]" onClick={() => setFriendsOpen("friends")}>
                {tx("Xem tất cả")}
              </button>
            </div>
            <p className="mb-2.5 text-[12.5px] text-[var(--sp-muted)]">{tx("{0} người bạn", [friends.length])}</p>
            <FriendGrid ids={friends.slice(0, 6)} />
          </div>
        </div>

        <div className="min-w-0">
          {tab === "posts" &&
            (posts.length ? (
              posts.map((p) => <ProfilePost key={p.id} post={p} now={now} />)
            ) : (
              <Empty>{mine ? tx("Bạn chưa đăng bài nào. Vào Cộng đồng để chia sẻ bài ôn đầu tiên!") : tx("Chưa có bài viết nào.")}</Empty>
            ))}
          {tab === "friends" && (
            <div className={`${card} p-4`}>
              <div className="flex items-center justify-between">
                <h3 className="text-[16px] font-bold">{tx("Bạn bè · {0}", [friends.length])}</h3>
                <button type="button" className={btnGhost} onClick={() => setFriendsOpen("friends")}>
                  {tx("Xem dạng bảng")}
                </button>
              </div>
              <div className="mt-3.5">{friends.length ? <FriendGrid ids={friends} big /> : <p className="text-[14px] text-[var(--sp-muted)]">{tx("Chưa có bạn bè.")}</p>}</div>
            </div>
          )}
          {tab === "saved" &&
            (saved.length ? (
              saved.map((p) => (
                <ProfilePost
                  key={p.id}
                  post={p}
                  now={now}
                  top={
                    <div className="mb-2 flex justify-between text-[12px] font-semibold text-[var(--sp-muted)]">
                      <span>
                        🔖 {tx("Đã lưu · bài của")} <PersonName p={p.by} className="!text-[var(--sp-peri-dark)]" />
                      </span>
                      <button type="button" className="font-bold text-[var(--sp-pink-dark)]" onClick={() => { toggleSave(p.id); toast(tx("Đã bỏ lưu bài viết")); }}>
                        {tx("Bỏ lưu")}
                      </button>
                    </div>
                  }
                />
              ))
            ) : (
              <Empty>{tx("Chưa lưu bài nào. Bấm 🔖 Lưu ở bài viết trong Cộng đồng để xem lại tại đây.")}</Empty>
            ))}
        </div>
      </div>

      {friendsOpen && <FriendsDialog ownerId={id} ownerName={mine ? "" : person.name} initial={friendsOpen} onClose={() => setFriendsOpen(null)} />}
      {editOpen && <EditAbout bio={meta.bio} school={meta.school} onClose={() => setEditOpen(false)} onSaved={() => { setEditOpen(false); toast(tx("Đã lưu giới thiệu")); }} />}
      {cropFile && (
        <AvatarCropper
          file={cropFile}
          busy={busy === "avatar"}
          onCancel={() => setCropFile(null)}
          onPickAnother={() => avatarRef.current?.click()}
          onConfirm={(blob) => void onAvatarCropped(blob)}
        />
      )}
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className={`${card} p-8 text-center text-[14px] text-[var(--sp-muted)]`}>{children}</div>;
}

function ProfilePost({ post, now, top }: { post: Post; now: number; top?: React.ReactNode }) {
  const label = TYPE_LABEL[post.type];
  return (
    <article className={`${card} mb-4 px-[18px] pb-3 pt-4`}>
      {top}
      <div className="flex items-start gap-3">
        <Avatar p={post.by} />
        <div className="min-w-0 flex-1">
          <PersonName p={post.by} className="text-[14.5px]" />
          {label && <span className={`ml-1.5 rounded-full px-2 py-0.5 text-[11.5px] font-bold ${label[1]}`}>{tx(label[0])}</span>}
          <p className="mt-0.5 text-[12.5px] text-[var(--sp-muted)]">
            {tx(agoText(post.at, now))} · 🌏 {tx("Công khai")} ·{" "}
            <span className="rounded-md bg-[var(--sp-lav)] px-1.5 text-[11.5px] font-bold text-[var(--sp-peri-dark)]">{tx(post.subject)}</span>
          </p>
        </div>
      </div>
      <PostBody post={post} onPreview={() => {}} onSaveItem={() => {}} />
      {post.type === "share" && post.orig && (
        <div className="mt-3 rounded-2xl border-[1.5px] border-[var(--sp-line)] bg-[var(--sp-surface-2)] p-3.5">
          <PersonName p={post.orig.by} className="text-[13.5px]" />
          <PostBody post={post.orig} onPreview={() => {}} onSaveItem={() => {}} />
        </div>
      )}
      <div className="mt-3 flex gap-4 border-t border-[var(--sp-line)] pt-2.5 text-[13px] font-semibold text-[var(--sp-muted)]">
        <span>❤️ {post.likes}</span>
        <span>💬 {tx("{0} bình luận", [post.comments.length])}</span>
        <Link href="/community" className="ml-auto font-bold text-[var(--sp-text-2)] hover:underline">
          {tx("Xem trong Cộng đồng →")}
        </Link>
      </div>
    </article>
  );
}

function FriendGrid({ ids, big = false }: { ids: string[]; big?: boolean }) {
  return (
    <div className={`grid gap-2.5 ${big ? "grid-cols-[repeat(auto-fill,minmax(120px,1fr))]" : "grid-cols-3"}`}>
      {ids.map((fid) => {
        const f = fid === "me" ? null : findPerson(fid);
        return (
          <Link key={fid} href={`/profile/${fid}`} className="min-w-0">
            <span
              className="flex aspect-square items-center justify-center overflow-hidden rounded-2xl border-2 border-[var(--sp-purple-deep)] text-[20px] font-extrabold text-white"
              style={{ background: f ? f.color : "var(--sp-lav)" }}
            >
              {f ? f.short : <UserAvatar size={120} rounded="rounded-none" className="h-full w-full" />}
            </span>
            <small className="mt-1 block truncate text-[12px] font-bold text-[var(--sp-ink)]">{f ? f.name : tx("Bạn")}</small>
          </Link>
        );
      })}
    </div>
  );
}

function FriendsDialog({ ownerId, ownerName, initial, onClose }: { ownerId: string; ownerName: string; initial: "friends" | "following"; onClose: () => void }) {
  const s = useCommunity();
  const [tab, setTab] = useState(initial);
  const [q, setQ] = useState("");
  const friends = friendIds(ownerId, s.following);
  const following = followingIds(ownerId, s.following);
  const myFriends = friendIds("me", s.following);
  const ids = (tab === "friends" ? friends : following).filter((fid) => {
    const name = fid === "me" ? tx("Bạn") : findPerson(fid)?.name || "";
    return name.toLowerCase().includes(q.trim().toLowerCase());
  });
  return (
    <Modal onClose={onClose} wide>
      <h3 className="pr-8 text-[19px] font-bold">{ownerName ? tx("Bạn bè của {0}", [ownerName]) : tx("Bạn bè của bạn")}</h3>
      <div className="mt-2.5 flex gap-1.5">
        {([["friends", tx("Bạn bè · {0}", [friends.length])], ["following", tx("Đang theo dõi · {0}", [following.length])]] as const).map(([k, l]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`h-8 rounded-full border-[1.5px] px-3 text-[12.5px] font-bold ${tab === k ? "border-[var(--sp-purple-deep)] bg-[var(--sp-purple-deep)] text-white" : "border-[var(--sp-line)] text-[var(--sp-purple-deep)]"}`}
          >
            {l}
          </button>
        ))}
      </div>
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={tx("Tìm theo tên…")}
        className="mt-2.5 h-[38px] w-full rounded-xl border-[1.5px] border-[var(--sp-line)] bg-[var(--sp-surface)] px-3 text-[13.5px] text-[var(--sp-ink)] outline-none focus:border-[var(--sp-peri)]"
      />
      <div className="mt-2 max-h-[52vh] overflow-y-auto">
        {ids.length === 0 && <p className="py-8 text-center text-[14px] text-[var(--sp-muted)]">{tx("Không tìm thấy ai.")}</p>}
        {ids.map((fid) => {
          if (fid === "me") {
            return (
              <div key="me" className="flex items-center gap-3 rounded-2xl px-1.5 py-2">
                <Avatar p={{ name: tx("Bạn"), short: "", color: "", me: true }} size={46} />
                <b className="text-[14.5px]">{tx("Bạn")}</b>
              </div>
            );
          }
          const f = findPerson(fid) as Person;
          const on = s.following.includes(f.name);
          const mutual = myFriends.filter((m) => (f.friends || []).includes(m)).length;
          return (
            <div key={fid} className="flex items-center gap-3 rounded-2xl px-1.5 py-2 hover:bg-[var(--sp-surface-2)]">
              <Link href={`/profile/${fid}`} onClick={onClose}>
                <Avatar p={f} size={46} link={false} />
              </Link>
              <Link href={`/profile/${fid}`} onClick={onClose} className="min-w-0 flex-1">
                <b className="text-[14.5px] text-[var(--sp-ink)]">{f.name}</b>
                <small className="block truncate text-[12.5px] text-[var(--sp-muted)]">
                  {f.school} · {f.major}
                  {mutual > 0 && ` · ${tx("{0} bạn chung", [mutual])}`}
                </small>
              </Link>
              <Link href={`/profile/${fid}`} onClick={onClose} className="hidden h-[34px] items-center rounded-xl border-[1.5px] border-[var(--sp-line)] px-3 text-[12.5px] font-bold text-[var(--sp-text-2)] sm:inline-flex">
                {tx("Xem trang")}
              </Link>
              <button
                type="button"
                onClick={() => toggleFollow(f.name)}
                className={`h-[34px] shrink-0 rounded-xl border-[1.5px] border-[var(--sp-purple-deep)] px-3 text-[12.5px] font-bold ${on ? "bg-[var(--sp-purple-deep)] text-white" : "text-[var(--sp-purple-deep)]"}`}
              >
                {on ? tx("Đang theo dõi") : tx("＋ Theo dõi")}
              </button>
            </div>
          );
        })}
      </div>
    </Modal>
  );
}

function EditAbout({ bio: bio0, school: school0, onClose, onSaved }: { bio: string; school: string; onClose: () => void; onSaved: () => void }) {
  const [bio, setBio] = useState(bio0);
  const [school, setSchool] = useState(school0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    setSaving(true);
    setError("");
    try {
      await saveAbout(bio, school);
      onSaved();
    } catch (e) {
      setError(storageError(e));
    } finally {
      setSaving(false);
    }
  }
  const field = "mt-1.5 w-full rounded-xl border-[1.5px] border-[var(--sp-line)] bg-[var(--sp-surface)] px-3 py-2 text-[14px] text-[var(--sp-ink)] outline-none focus:border-[var(--sp-peri)]";
  return (
    <Modal onClose={onClose}>
      <h3 className="pr-8 text-[20px] font-bold">{tx("Chỉnh sửa giới thiệu")}</h3>
      <p className="text-[13px] text-[var(--sp-muted)]">{tx("Tên và ảnh đại diện đổi ở trang này hoặc ở Cài đặt.")}</p>
      <label className="mt-4 block text-[14px] font-semibold text-[var(--sp-text-2)]">
        {tx("Trường, ngành")}
        <input value={school} onChange={(e) => setSchool(e.target.value)} maxLength={SCHOOL_MAX} placeholder={tx("VD: UEH · Kinh doanh quốc tế · K49")} className={field} />
      </label>
      <label className="mt-3 block text-[14px] font-semibold text-[var(--sp-text-2)]">
        {tx("Giới thiệu ngắn")}
        <textarea value={bio} onChange={(e) => setBio(e.target.value)} maxLength={BIO_MAX} placeholder={tx("Bạn đang ôn môn gì, mục tiêu thế nào…")} className={`${field} min-h-[80px]`} />
        <small className="block text-right text-[12px] font-normal text-[var(--sp-soft)]">
          {bio.length}/{BIO_MAX}
        </small>
      </label>
      {error && <p className="mt-2 rounded-xl bg-[var(--sp-red-bg)] px-3 py-2 text-[13px] text-[var(--sp-red-dark)]">{error}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className={btnGhost} onClick={onClose}>
          {tx("Huỷ")}
        </button>
        <button type="button" className={btn} disabled={saving} onClick={() => void save()}>
          {saving ? tx("Đang lưu…") : tx("Lưu")}
        </button>
      </div>
    </Modal>
  );
}
