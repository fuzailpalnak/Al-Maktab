import { Redirect, useRouter } from "expo-router";
import { FlatList, Pressable, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSync } from "../../src/data/backup.tsx";
import type { Resume, ShelfBook } from "../../src/data/store.ts";
import { useStored } from "../../src/data/use.tsx";
import { count, plainTitle, titleOf, under } from "../../src/study/names.ts";
import { Loading, StarSpinner, Working } from "../../src/ui/loading.tsx";
import { Button, Cover, Fade, Fold, Icon, IconButton, OwnTitle, Pattern, Rise, Star, Surface, T } from "../../src/ui/parts.tsx";
import { Screen } from "../../src/ui/screen.tsx";
import { useRemoveBook } from "../../src/ui/remove-book.tsx";
import { useStudy } from "../../src/ui/study-book.tsx";
import { useTakeNotes } from "../../src/ui/take-notes.tsx";
import { color, coverOf, rubric } from "../../src/ui/theme.ts";

/** The books someone is studying, the one to go on with on top. The way to more always stands over the bar, however far the list is scrolled. */
export default function Shelf() {
  const router = useRouter(), takeNotes = useTakeNotes(), { getting } = useSync();
  const found = useStored(async (s) => ({ books: await s.shelf(), next: await s.resume(), welcomed: await s.recall<boolean>("welcomed"), coming: (await s.missing()).length > 0 }), []);
  if (!found) return <Screen wash="pattern"><Loading /></Screen>;
  const { books, next, welcomed, coming } = found;
  if (!next) return welcomed || coming ? <NoBooks coming={coming} /> : <Redirect href="/welcome" />;
  const others = books.filter((b) => b.id !== next.book.id);
  return (
    <Screen wash="pattern">
      <FlatList data={others} numColumns={2} keyExtractor={(b) => String(b.id)}
        columnWrapperStyle={{ gap: 20 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 28, paddingBottom: 148 }}
        ListHeaderComponent={<>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 16, paddingBottom: 20 }}>
            <T as="hero" style={{ flex: 1, paddingLeft: 4 }} accessibilityRole="header">My books</T><HelpButton /><AccountButton />
          </View>
          {getting > 0 && <View style={{ paddingLeft: 4, paddingBottom: 12, marginTop: -8 }}><Working>{`Getting ${count(getting, "more book")}…`}</Working></View>}
          <GoOn {...next} />
          {others.length > 0 && <T as="title" style={{ fontSize: 24, lineHeight: 28, paddingLeft: 4, paddingTop: 32, marginBottom: -12 }} accessibilityRole="header">More books</T>}
        </>}
        renderItem={({ item: b, index }) => (
          <Rise after={Math.min(index, 5) * 60} style={{ flex: 1, maxWidth: "47%" }}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Take notes in ${plainTitle(b.title, b.name)}`} onPress={() => takeNotes(b.id)} style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.97 : 1 }] })}>
              <Cover id={b.id} title={b.title} name={b.name} height={200} foot={56} />
              <T as="strong" name style={{ paddingTop: 12 }} numberOfLines={2}>{plainTitle(b.title, b.name)}</T>
              <T as="small" tone={color.soft} style={{ paddingTop: 2 }}>{about(b)}</T>
            </Pressable>
            <Doors book={b} />
          </Rise>
        )} />
      {/* the bar lies over the last 32 of the screen */}
      <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingTop: 40, paddingHorizontal: 20, paddingBottom: 32, pointerEvents: "box-none" }}>
        <Fade /><Button look="main" big icon="plus" onPress={() => router.push("/library")}>Get a book</Button>
      </View>
    </Screen>
  );
}

/** What there is to study in a book, and under whom. */
const about = (b: ShelfBook) => (b.notes ? `${count(b.notes, "note")} ${under(b.teachers).replace(/^[UO]/, (c) => c.toLowerCase())}` : "No notes yet");

/** On the cover of a book: the pencil to take notes, the open book to study them, and the bin to remove it. */
function Doors({ book: b }: { book: ShelfBook }) {
  const study = useStudy(), takeNotes = useTakeNotes(), removeBook = useRemoveBook(), name = plainTitle(b.title, b.name), none = !b.notes && !b.linked, half = { flex: 1, width: undefined };
  return (
    <View style={{ position: "absolute", top: 144, left: 14, right: 8, flexDirection: "row", gap: 6 }}>
      <IconButton icon="edit" label={`Take notes in ${name}`} fill={color.card} style={half} onPress={() => takeNotes(b.id)} />
      <IconButton icon="book" label={none ? `Study ${name}. No notes yet` : `Study ${name}`} {...(none && { tone: "#FFFFFF" })} fill={none ? "rgba(0,0,0,0.3)" : color.card} style={half} onPress={() => study(b)} />
      <IconButton icon="bin" label={`Remove ${name}`} tone="#FFFFFF" fill="rgba(0,0,0,0.3)" style={half} onPress={() => removeBook(b)} />
    </View>
  );
}

const raised = { boxShadow: "0 4px 16px rgba(90,40,24,0.1)" };
function HelpButton() {
  const router = useRouter();
  return <IconButton icon="help" label="Help" fill={color.card} style={raised} onPress={() => router.push("/help")} />;
}
/** With a dot while there are notes that would be lost with the phone. */
function AccountButton() {
  const router = useRouter(), { sync, session, error, at } = useSync(), waiting = useStored(() => sync.waiting(), [at]);
  const unsafe = !!waiting && (!session || !!error); // someone without a place was told, and need not be told by a dot for ever
  return (
    <View>
      <IconButton icon="person" label={unsafe ? "Account and backup. Some notes are only on this phone" : "Account and backup"} fill={color.card} style={raised} onPress={() => router.push("/account")} />
      {unsafe && <View style={{ position: "absolute", top: 0, right: 0, width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: color.paper, backgroundColor: color.accent, pointerEvents: "none" }} />}
    </View>
  );
}

/** The book in hand: one press back to the place where the last lesson stopped. */
function GoOn({ book: b, far }: Resume) {
  const wide = useWindowDimensions().width >= 380;
  const study = useStudy(), takeNotes = useTakeNotes(), removeBook = useRemoveBook(), none = !b.notes && !b.linked, write = () => takeNotes(b.id);
  return (
    <View style={{ borderTopLeftRadius: 6, borderBottomLeftRadius: 6, borderTopRightRadius: 28, borderBottomRightRadius: 28, overflow: "hidden", boxShadow: "0 16px 32px rgba(40,24,16,0.2)" }}>
      <Surface tones={coverOf(b.id)} /><Pattern opacity={0.28} fade="corner" size={[350, 240]} /><Fold width={8} />
      <Pressable accessibilityRole="button" accessibilityLabel={`Take notes in ${plainTitle(b.title, b.name)}`} onPress={write} style={{ paddingTop: 16, paddingBottom: 20, paddingLeft: 28, paddingRight: 20 }}>
        <OwnTitle title={b.title} name={b.name} size={30} />
        {!!titleOf(b.title, b.name).roman && <T as="title" tone="#FFFFFF" style={{ paddingTop: 8 }} numberOfLines={2}>{plainTitle(b.title, b.name)}</T>}
        <T as="small" tone="#FFFFFF" style={{ paddingTop: 4 }}>{about(b)}</T>
        {far > 0 && <View style={{ height: 4, borderRadius: 2, marginTop: 20, backgroundColor: "rgba(255,255,255,0.26)" }}><View style={{ height: 4, borderRadius: 2, width: `${Math.max(3, far * 100)}%`, backgroundColor: "#FFFFFF" }} /></View>}
      </Pressable>
      <View style={{ flexDirection: "row", gap: 8, paddingLeft: 24, paddingRight: 16, paddingBottom: 24 }}>
        <Button look="light" big {...(wide && { icon: "edit" })} style={{ flex: 1.35, paddingHorizontal: 4 }} onPress={write}>Take notes</Button>
        <Button look="light" big {...(none && { tone: "#FFFFFF", label: "Study. No notes yet" })} {...(wide && { icon: "book" })} style={{ flex: 1, paddingHorizontal: 4, ...(none && { backgroundColor: "rgba(255,255,255,0.18)" }) }} onPress={() => study(b)}>Study</Button>
        <IconButton icon="bin" label="Remove this book" tone="#FFFFFF" fill="rgba(255,255,255,0.18)" style={{ width: 56, height: 56, borderRadius: 28 }} onPress={() => removeBook(b)} />
      </View>
    </View>
  );
}

/** Nothing here yet: says so, and what to do about it. */
function NoBooks({ coming }: { coming: boolean }) {
  const small = useWindowDimensions().height < 680;
  const router = useRouter(), insets = useSafeAreaInsets(), { getting } = useSync();
  const beside = (turn: string, side: object) => <View style={{ position: "absolute", top: 24, width: 128, height: 184, borderTopLeftRadius: 4, borderBottomLeftRadius: 4, borderTopRightRadius: 14, borderBottomRightRadius: 14, overflow: "hidden", transform: [{ rotate: turn }], ...side }}><Surface tones={["#EFE6DF", "#E9DFD7", "#E3D8CF"]} /></View>;
  return (
    <Screen wash="pattern">
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 24, paddingRight: 20, paddingTop: 16 }}>
        <T as="hero" style={{ flex: 1 }} accessibilityRole="header">My books</T><HelpButton /><IconButton icon="person" label="Account and backup" fill={color.card} style={raised} onPress={() => router.push("/account")} />
      </View>
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: 32 }}>
        <Rise style={{ width: 272, height: 232, ...(small ? { marginTop: -32, marginBottom: -16 } : { marginBottom: 24 }) }}><View style={{ flex: 1, transform: [{ scale: small ? 0.68 : 1 }] }}>
          {beside("-9deg", { left: 0 })}{beside("9deg", { right: 0 })}
          <View style={{ position: "absolute", left: 62, top: 0, width: 148, height: 212, borderTopLeftRadius: 4, borderBottomLeftRadius: 4, borderTopRightRadius: 16, borderBottomRightRadius: 16, overflow: "hidden", alignItems: "center", justifyContent: "center", boxShadow: "0 24px 48px rgba(120,30,20,0.28)" }}>
            <Surface tones={rubric} glow /><Pattern opacity={0.3} size={[148, 212]} tile={42} /><Fold />
            {getting > 0 ? <View style={{ padding: 16, borderRadius: 48, backgroundColor: color.paper }}><StarSpinner /></View> : <Star size={64} fill={color.paper}><Icon name={coming ? "down" : "plus"} size={22} tone={color.accent} /></Star>}
          </View>
        </View></Rise>
        <T as="title" style={{ textAlign: "center" }} accessibilityRole="header">{coming ? "Your books are on their way" : "No books added yet"}</T>
        <T tone={color.soft} style={{ textAlign: "center", paddingTop: 12 }}>{coming ? "Your notes are here already. The books they belong to follow as soon as there is internet." : "Get the book you are studying, and it will stand here. Then you can take notes in it, also without internet."}</T>
      </View>
      <View style={{ paddingHorizontal: 32, paddingBottom: Math.max(insets.bottom, 16) }}>
        <Button look="main" big icon="plus" onPress={() => router.push("/library")}>{coming ? "Get another book" : "Get a book"}</Button>
        <Button look="bare" style={{ marginTop: 8 }} onPress={() => router.push("/welcome")}>See how notes work</Button>
      </View>
    </Screen>
  );
}
