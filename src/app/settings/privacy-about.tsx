import React from "react";
import { PrivacyAudienceScreen } from "../../components/privacy/PrivacyAudienceScreen";
import { STANDARD_VISIBILITY_OPTIONS } from "../../components/privacy/privacyConfig";

export default function PrivacyAboutScreen() {
  return (
    <PrivacyAudienceScreen
      title="About Me"
      subtitle="Control who can read your About bio"
      headerIcon="information-circle-outline"
      introTitle="About Me bio privacy"
      introText="Your About bio appears inside Personal Information on mobile and browser Contact Info."
      sectionTitle="Who can see my About bio"
      sectionIcon="reader-outline"
      privacyKey="aboutVisibility"
      options={STANDARD_VISIBILITY_OPTIONS}
      exceptionField="aboutExceptions"
      footerNote="About Me privacy stays separate from Status updates and Custom Status."
    />
  );
}
