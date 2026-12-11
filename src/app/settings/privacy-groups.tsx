import React from "react";
import { PrivacyAudienceScreen } from "../../components/privacy/PrivacyAudienceScreen";
import { STANDARD_VISIBILITY_OPTIONS } from "../../components/privacy/privacyConfig";

const GROUP_OPTIONS = STANDARD_VISIBILITY_OPTIONS.filter(
  (o) => o.value !== "nobody",
);

export default function PrivacyGroupsScreen() {
  return (
    <PrivacyAudienceScreen
      title="Groups"
      subtitle="Choose who can add you to group chats"
      headerIcon="chatbubbles-outline"
      introTitle="Group invitation controls"
      introText="Restricting who can add you directly means excluded people will need to send you a private group invite link instead."
      sectionTitle="Who can add me to groups"
      sectionIcon="people-outline"
      privacyKey="groupAddPermission"
      options={GROUP_OPTIONS}
      exceptionField="groupAddExceptions"
      footerNote="Group admins outside your chosen audience can still invite you via direct message."
    />
  );
}
