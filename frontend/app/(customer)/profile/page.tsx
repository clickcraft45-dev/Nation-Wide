"use client";

import { DetailLayout } from "@/components/ui/detail-layout";
import { useEffect, useState, type SubmitEvent } from "react";
import type { CustomerDto } from "@nationwide/shared-types";
import { apiClient } from "@/lib/api-client";
import { useToast } from "@/components/ui/toast";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PhoneInput } from "@/components/ui/phone-input";
import { Input, Label } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/page-state";
import { ChangePasswordForm } from "@/components/settings/change-password-form";
import { InstallAppButton } from "@/components/pwa/install-prompt";
import { isValidE164 } from "@/lib/dial-codes";

export default function CustomerProfilePage() {
  const [customer, setCustomer] = useState<CustomerDto | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [alternatePhone, setAlternatePhone] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const { showToast } = useToast();

  useEffect(() => {
    apiClient
      .get<CustomerDto>("/customers/me")
      .then((data) => {
        setCustomer(data);
        setName(data.name);
        setEmail(data.email ?? "");
        setAddress(data.address ?? "");
        setAlternatePhone(data.alternatePhone ?? "");
      })
      .catch(() => setError("Failed to load your profile."))
      .finally(() => setIsLoading(false));
  }, []);

  async function handleSave(e: SubmitEvent) {
    e.preventDefault();
    if (alternatePhone && !isValidE164(alternatePhone)) {
      showToast({ variant: "error", title: "Enter the alternate number with its country code, e.g. +919876543210." });
      return;
    }
    setIsSaving(true);
    try {
      const updated = await apiClient.patch<CustomerDto>("/customers/me", {
        name: name.trim(),
        email: email.trim() || undefined,
        address: address.trim() || undefined,
        alternatePhone: alternatePhone.trim() || null,
      });
      setCustomer(updated);
      showToast({ variant: "success", title: "Profile updated" });
    } catch {
      showToast({ variant: "error", title: "Failed to update profile" });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-foreground">Profile</h1>
        <p className="text-sm text-muted-foreground">Manage your account details.</p>
      </div>

      {isLoading && <Skeleton className="h-64 w-full" />}
      {!isLoading && error && <ErrorState message={error} />}

      {!isLoading && !error && customer && (
        <>
          <DetailLayout
            aside={
              <>
              <Card>
                <CardHeader>
                  <CardTitle>Change password</CardTitle>
                </CardHeader>
                <CardContent>
                  <ChangePasswordForm />
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle>Install the app</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    Put NationWide on your Home Screen to book pickups and track shipments in one tap,
                    on iPhone, Android or desktop.
                  </p>
                  <InstallAppButton className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                </CardContent>
              </Card>
              </>
            }
          >
            <Card>
              <CardHeader>
                <CardTitle>Personal information</CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSave} className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="name">Name</Label>
                    <Input id="name" value={name} onChange={(e) => setName(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="phone">Phone</Label>
                    <Input
                      id="phone"
                      value={customer.phone?.startsWith("+") ? customer.phone : ""}
                      placeholder="Not added yet"
                      disabled
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="alternate-phone">Alternate phone (optional)</Label>
                    <PhoneInput id="alternate-phone" value={alternatePhone} onChange={setAlternatePhone} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="email">Email</Label>
                    <Input
                      id="email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="address">Address</Label>
                    <Input
                      id="address"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Button type="submit" isLoading={isSaving}>
                      Save changes
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          </DetailLayout>
        </>
      )}
    </div>
  );
}
