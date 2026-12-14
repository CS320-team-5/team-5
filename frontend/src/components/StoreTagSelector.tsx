import { useEffect, useMemo, useState } from "react";
import Fuse from "fuse.js";
import {getStoreTags, createStoreTag, type StoreTag,} from "../services/store";

type Props = {
  value: StoreTag | null;
  onChange: (tag: StoreTag | null) => void;
};

function cleanName(name: string) {
  return name.replace(/^[\s#]+/, "").trim().replace(/\s+/g, " ");
}

export default function StoreTagSelector({ value, onChange }: Props) {
  const [tags, setTags] = useState<StoreTag[]>([]);
  const [query, setQuery] = useState(value?.enterprisename ?? "");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function loadTags() {
      try {
        const rows = await getStoreTags(controller.signal);
        if (!controller.signal.aborted) setTags(rows);
      } catch (error) {
        if (!controller.signal.aborted) {
          setError(
            error instanceof Error ? error.message : "Could not load tags.",
          );
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    loadTags();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (value) setQuery(value.enterprisename);
  }, [value]);
  const search = useMemo(
    () =>
      new Fuse(tags, {
        keys: ["enterprisename"],
        threshold: 0.35,
        ignoreLocation: true,
      }),
    [tags],
  );

  const name = cleanName(query);
  const exactMatch = tags.find(
    (tag) =>
      cleanName(tag.enterprisename).toLowerCase() === name.toLowerCase(),
  );

  const suggestions = name
    ? search.search(name).map((result) => result.item).slice(0, 5)
    : [...tags]
        .sort(
          (a, b) =>
            b.active_cart_count - a.active_cart_count ||
            a.enterprisename.localeCompare(b.enterprisename),
        )
        .slice(0, 5);

  function selectTag(tag: StoreTag) {
    setQuery(tag.enterprisename);
    onChange(tag);
    setError("");
  }

  async function addTag() {
    if (saving || !name || name.length > 100) return;
    if (exactMatch) {
      selectTag(exactMatch);
      return;
    }

    setSaving(true);
    setError("");

    try {
      const tag = await createStoreTag(name);
      setTags((previous) => [
        ...previous.filter((item) => item.storeid !== tag.storeid),
        tag,
      ]);
      selectTag(tag);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not add tag.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="store-tag-selector">
      <label htmlFor="store-input">2. Store or Service Tag<span className="reqStar">*</span></label>
      <input
        id="store-input"
        type="text"
        value={query}
        maxLength={100}
        placeholder="Search tags, e.g. Target or DoorDash"
        className="general-text"
        autoComplete="off"
        required
        disabled={saving}
        onChange={(event) => {
          setQuery(event.target.value);
          onChange(null);
          setError("");
        }}
      />
      <input type="hidden" name="store" value={value?.storeid ?? ""} />
      {loading && <p role="status">Loading tags...</p>}
      {error && <p role="alert">{error}</p>}
      {!loading && !value && (
        <div className="store-suggestions">
          <p>{name ? "Suggested tags" : "Popular tags"}</p>
          {suggestions.map((tag) => (
            <button
              key={tag.storeid}
              type="button"
              disabled={saving}
              onClick={() => selectTag(tag)}
            >
              #{tag.enterprisename.toLowerCase()}
            </button>
          ))}
          {name && !exactMatch && (
            <button type="button" disabled={saving} onClick={addTag}>
              {saving ? "Adding tag..." : `Add tag "${name}"`}
            </button>
          )}
        </div>
      )}
      {value && (
        <p role="status">
            Selected: #{value.enterprisename.toLowerCase()}</p>
      )}
    </div>
  );
}