import React from "react";
import { PrivacyAudienceScreen } from "../../components/privacy/PrivacyAudienceScreen";
import { STANDARD_VISIBILITY_OPTIONS } from "../../components/privacy/privacyConfig";

export default function PrivacyProfilePhotoScreen() {
  return (
    <PrivacyAudienceScreen
      title="Profile photo"
      subtitle="Control who sees your profile avatar"
      headerIcon="person-circle-outline"
      introTitle="Profile photo audience"
      introText="Choose who can view your profile avatar across chats, search results, and Contact Info."
      sectionTitle="Who can see my profile photo"
      sectionIcon="eye-outline"
      privacyKey="profilePhotoVisibility"
      options={STANDARD_VISIBILITY_OPTIONS}
      exceptionField="profilePhotoExceptions"
      footerNote="Contacts you exclude will see a generic avatar instead of your profile picture."
    />
  );
}
