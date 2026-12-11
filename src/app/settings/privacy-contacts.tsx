import React, { useCallback } from "react";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { ContactSelectionView } from "../../components/privacy/ContactSelectionView";
import {
  EXCLUSION_META,
  type ExclusionField,
} from "../../components/privacy/privacyConfig";
import { ContactSelectionSkeleton } from "../../components/privacy/PrivacySkeletons";
import { privacyStore, usePrivacyStore } from "../../lib/privacy/privacyStore";

const VALID_FIELDS = new Set<string>(Object.keys(EXCLUSION_META));

export default function PrivacyContactsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ field?: string }>();
  const { privacy, loading, isLoaded } = usePrivacyStore();

  const rawField = Array.isArray(params.field) ? params.field[0] : params.field;
  const field: ExclusionField =
    rawField && VALID_FIELDS.has(rawField)
      ? (rawField as ExclusionField)
      : "statusExceptions";
  const meta = EXCLUSION_META[field];
  const initialIds = (privacy[field] as string[] | undefined) ?? [];

  useFocusEffect(
    useCallback(() => {
      void privacyStore.loadAll({ refresh: false });
    }, []),
  );

  const handleClose = useCallback(() => {
    if (router.canGoBack?.()) {
      router.back();
    } else {
      router.replace("/settings/privacy" as never);
    }
  }, [router]);

  const handleSave = useCallback(
    async (ids: string[]) => {
      return privacyStore.setPrivacy(field, ids);
    },
    [field],
  );

  if (loading && !isLoaded) {
    return <ContactSelectionSkeleton />;
  }

  return (
    <ContactSelectionView
      title={meta.title}
      description={meta.subtitle}
      initialSelectedIds={initialIds}
      mode={meta.mode}
      onClose={handleClose}
      onSave={handleSave}
    />
  );
}
