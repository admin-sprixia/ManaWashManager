import React from 'react';
import { DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { JobBoardScreen } from '../screens/JobBoardScreen';
import { NewWashScreen } from '../screens/NewWashScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { CustomerProfileScreen } from '../screens/CustomerProfileScreen';
import { CustomersScreen } from '../screens/customers/CustomersScreen';
import { EditCustomerScreen } from '../screens/customers/EditCustomerScreen';
import { EditVehicleScreen } from '../screens/customers/EditVehicleScreen';
import { ReportsScreen } from '../screens/ReportsScreen';
import { DayWashesScreen } from '../screens/DayWashesScreen';
import { JobDetailScreen } from '../screens/JobDetailScreen';
import { MoreScreen } from '../screens/MoreScreen';
import { HqHomeScreen } from '../screens/HqHomeScreen';
import { TeamScreen } from '../screens/TeamScreen';
import { StaffReportScreen } from '../screens/StaffReportScreen';
import { ExpensesScreen, type ExpenseItem } from '../screens/ExpensesScreen';
import { AddExpenseScreen } from '../screens/AddExpenseScreen';
import { RemindersScreen } from '../screens/RemindersScreen';
import { InboxScreen } from '../screens/InboxScreen';
import { ConversationScreen } from '../screens/ConversationScreen';
import { CashScreen } from '../screens/CashScreen';
import { AttendanceScreen } from '../screens/AttendanceScreen';
import { ErrorLogScreen } from '../screens/ErrorLogScreen';
import { InventoryScreen } from '../screens/InventoryScreen';
import { ProductsScreen } from '../screens/ProductsScreen';
import { RewardsScreen } from '../screens/RewardsScreen';
import { BranchProfileScreen } from '../screens/BranchProfileScreen';
import { BranchVehiclesScreen } from '../screens/BranchVehiclesScreen';
import { ServicePointsScreen } from '../screens/ServicePointsScreen';
import { BusinessScreen } from '../screens/business/BusinessScreen';
import { CatalogServicesScreen } from '../screens/business/CatalogServicesScreen';
import { ServiceEditorScreen } from '../screens/business/ServiceEditorScreen';
import { PlanEditorScreen } from '../screens/business/PlanEditorScreen';
import { VehicleGuideScreen } from '../screens/VehicleGuideScreen';
import { MenuScreen } from '../screens/MenuScreen';
import { PriceListScreen } from '../screens/business/PriceListScreen';
import { PricingRulesScreen } from '../screens/business/PricingRulesScreen';
import { BranchesScreen } from '../screens/business/BranchesScreen';
import { BranchDetailScreen } from '../screens/business/BranchDetailScreen';
import { OpenBranchScreen } from '../screens/business/OpenBranchScreen';
import { AddMemberScreen } from '../screens/places/AddMemberScreen';
import { CommunitiesScreen } from '../screens/places/CommunitiesScreen';
import { CommunitySetupScreen } from '../screens/places/CommunitySetupScreen';
import { PlaceDayScreen } from '../screens/places/PlaceDayScreen';
import { PlaceFormScreen } from '../screens/places/PlaceFormScreen';
import { PlaceLiveScreen } from '../screens/places/PlaceLiveScreen';
import { PlaceScreen } from '../screens/places/PlaceScreen';
import { MemberCardsScreen } from '../screens/cards/MemberCardsScreen';
import { MemberCardScreen } from '../screens/cards/MemberCardScreen';
import { SellCardScreen } from '../screens/cards/SellCardScreen';
import type { PickedCar } from '../components/cards/cardApi';
import { useAuth } from '../api/auth';
import { colors } from '@mana/ui';
import type { CardTier, DeliveryMode } from '@mana/domain';

/** Who a membership card is being sold to, when that's known already. */
export interface CardBuyer {
  /** Saved already. */
  customerId?: string;
  phone: string;
  name: string;
  /** Picked for the card already. */
  cars: PickedCar[];
  /** The size to show card prices for first, when no car is picked. */
  priceFor?: string;
}

export type RootStackParamList = {
  JobBoard: undefined;
  /** Home for Mana Wash HQ who work at no branch. */
  HqHome: undefined;
  /** `mode`: open on that menu (the home tab it was started from), when the branch offers it. */
  /** `addVehicleFor`: a customer id, from their profile: a wash for a vehicle of theirs not saved yet. */
  /** `services`: service ids to tick (a wash cancelled to be entered again). */
  NewWash: { registration?: string; mode?: DeliveryMode; addVehicleFor?: string; services?: string[] } | undefined;
  JobDetail: { jobId: string };
  CustomerProfile: { customerId: string };
  /** Everyone who has washed here, to look up or (owner, manager) add. */
  Customers: undefined;
  /** Owner, manager: a customer's name, number and vehicles; no id adds a new one. */
  EditCustomer: { customerId: string } | undefined;
  /** Owner, manager: one vehicle; no id adds it. */
  EditVehicle: { customerId: string; vehicleId?: string };
  More: undefined;
  /** `added`: the date of an expense just saved, so the list shows the period it falls in. */
  Expenses: { added?: string } | undefined;
  AddExpense: { edit?: ExpenseItem } | undefined;
  Settings: undefined;
  Reports: undefined;
  /** The owner's look back at one day's washes (default: yesterday). */
  DayWashes: { date?: string } | undefined;
  Team: undefined;
  StaffReport: undefined;
  Reminders: undefined;
  /** WhatsApp conversations on the business number (owners and managers). */
  Inbox: undefined;
  Conversation: { phone: string; name?: string | null };
  Cash: { date?: string } | undefined;
  Attendance: undefined;
  ErrorLog: undefined;
  Inventory: undefined;
  /** Products sold at the counter: anyone sells; the owner sees profit and voids. */
  Products: undefined;
  Rewards: undefined;
  /** Membership cards: find, sell and use them. `scan`: open the scanner at once. */
  MemberCards: { scan?: boolean; sellTo?: CardBuyer } | undefined;
  MemberCard: { cardId: string; sellTo?: CardBuyer };
  SellCard: { card: { id: string; label: string; tier: CardTier; name: string; /** One of the 50, and whether this sale still gets the founder washes. */ founder?: { no: number; keeps: boolean } | null }; sellTo?: CardBuyer; /** The holder's own card, filled again. */ renew?: boolean };
  /** The owner's branch details: name, contact, hours, holiday, location, how far it washes. */
  BranchProfile: undefined;
  BranchVehicles: undefined;
  ServicePoints: undefined;
  Business: undefined;
  BusinessServices: { tab?: 'services' | 'plans' } | undefined;
  /** Add (no id) or edit one business service. */
  BusinessServiceEdit: { serviceId?: string } | undefined;
  /** Add (no id) or edit one wash plan. */
  BusinessPlanEdit: { planId?: string } | undefined;
  /** Which size every vehicle is priced as; opened on a tab or size. */
  VehicleGuide: { category?: 'car' | 'bike'; size?: string } | undefined;
  /** The branch's hub, community and doorstep menus, for every vehicle or one; shared as a PDF. */
  Menu: undefined;
  BusinessPrices: undefined;
  BusinessRules: undefined;
  BusinessBranches: undefined;
  OpenBranch: undefined;
  BusinessBranch: { branchId: string };
  Communities: undefined;
  Place: { placeId: string };
  /** A new community, or a draft/live one's inspection. `at`/`label`: prefilled from where people are asking. */
  CommunitySetup: { placeId?: string; at?: { latitude: number; longitude: number }; label?: string; name?: string } | undefined;
  /** The owner reviews a draft and makes it live, or changes a live community's wash settings. */
  PlaceForm: { placeId: string };
  /** Shown once, straight after a community is approved. */
  PlaceLive: { placeId: string };
  PlaceDay: { placeId: string; day?: string };
  AddMember: { placeId: string };
};

const Stack = createNativeStackNavigator<RootStackParamList>();

const navTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: colors.surface,
    primary: colors.water,
    text: colors.waterInk,
    border: colors.border,
    card: colors.white,
  },
};

const slide = { animation: 'slide_from_right' as const };

/** Mana Wash HQ who work at no branch: HQ's home and tools only, no branch screens at all. */
function HqOnlyNavigator() {
  return (
    <NavigationContainer theme={navTheme}>
      <Stack.Navigator initialRouteName="HqHome" screenOptions={{ headerShown: false }}>
        <Stack.Screen name="HqHome" component={HqHomeScreen} />
        <Stack.Screen name="Business" component={BusinessScreen} options={slide} />
        <Stack.Screen name="BusinessServices" component={CatalogServicesScreen} options={slide} />
        <Stack.Screen name="BusinessServiceEdit" component={ServiceEditorScreen} options={slide} />
        <Stack.Screen name="BusinessPlanEdit" component={PlanEditorScreen} options={slide} />
        <Stack.Screen name="VehicleGuide" component={VehicleGuideScreen} options={slide} />
        <Stack.Screen name="BusinessPrices" component={PriceListScreen} options={slide} />
        <Stack.Screen name="BusinessRules" component={PricingRulesScreen} options={slide} />
        <Stack.Screen name="BusinessBranches" component={BranchesScreen} options={slide} />
        <Stack.Screen name="OpenBranch" component={OpenBranchScreen} options={slide} />
        <Stack.Screen name="BusinessBranch" component={BranchDetailScreen} options={slide} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

export function RootNavigator() {
  const { isOwner, canManageTeam, hqOnly } = useAuth();

  if (hqOnly) return <HqOnlyNavigator />;
  return (
    <NavigationContainer theme={navTheme}>
      {/* headerShown: false — every screen owns its full header treatment (a GradientHero
          for the Job Board, a ScreenHeader elsewhere), so the native stack header would
          just duplicate it. */}
      <Stack.Navigator initialRouteName="JobBoard" screenOptions={{ headerShown: false }}>
        <Stack.Screen name="JobBoard" component={JobBoardScreen} />
        {/* Its own page per car: "Wash" on a card must not reopen a wash begun for another car. */}
        <Stack.Screen name="NewWash" component={NewWashScreen} options={slide} getId={({ params }) => params?.registration ?? params?.addVehicleFor} />
        <Stack.Screen name="JobDetail" component={JobDetailScreen} options={slide} />
        <Stack.Screen name="CustomerProfile" component={CustomerProfileScreen} options={slide} />
        <Stack.Screen name="Customers" component={CustomersScreen} options={slide} />
        <Stack.Screen name="More" component={MoreScreen} options={slide} />
        <Stack.Screen name="Expenses" component={ExpensesScreen} options={slide} />
        <Stack.Screen name="AddExpense" component={AddExpenseScreen} options={slide} />
        <Stack.Screen name="Reminders" component={RemindersScreen} options={slide} />
        <Stack.Screen name="Inbox" component={InboxScreen} options={slide} />
        <Stack.Screen name="Conversation" component={ConversationScreen} options={slide} />
        <Stack.Screen name="Cash" component={CashScreen} options={slide} />
        <Stack.Screen name="Inventory" component={InventoryScreen} options={slide} />
        <Stack.Screen name="Products" component={ProductsScreen} options={slide} />
        <Stack.Screen name="Rewards" component={RewardsScreen} options={slide} />
        <Stack.Screen name="Menu" component={MenuScreen} options={slide} />
        <Stack.Screen name="MemberCards" component={MemberCardsScreen} options={slide} />
        <Stack.Screen name="MemberCard" component={MemberCardScreen} options={slide} />
        {/* Its own page per card: renewing from another card's sale must not reopen that sale. */}
        <Stack.Screen name="SellCard" component={SellCardScreen} options={slide} getId={({ params }) => params.card.id} />
        {/* Business admins are picked by phone, so the API decides who may use these. */}
        <Stack.Screen name="Business" component={BusinessScreen} options={slide} />
        <Stack.Screen name="BusinessServices" component={CatalogServicesScreen} options={slide} />
        <Stack.Screen name="BusinessServiceEdit" component={ServiceEditorScreen} options={slide} />
        <Stack.Screen name="BusinessPlanEdit" component={PlanEditorScreen} options={slide} />
        <Stack.Screen name="VehicleGuide" component={VehicleGuideScreen} options={slide} />
        <Stack.Screen name="BusinessPrices" component={PriceListScreen} options={slide} />
        <Stack.Screen name="BusinessRules" component={PricingRulesScreen} options={slide} />
        <Stack.Screen name="BusinessBranches" component={BranchesScreen} options={slide} />
        <Stack.Screen name="OpenBranch" component={OpenBranchScreen} options={slide} />
        <Stack.Screen name="BusinessBranch" component={BranchDetailScreen} options={slide} />
        {/* Anyone can inspect and draft a community and work its wash days; the owner approves. */}
        <Stack.Screen name="Communities" component={CommunitiesScreen} options={slide} />
        <Stack.Screen name="CommunitySetup" component={CommunitySetupScreen} options={slide} />
        <Stack.Screen name="Place" component={PlaceScreen} options={slide} />
        <Stack.Screen name="PlaceDay" component={PlaceDayScreen} options={slide} />
        <Stack.Screen name="AddMember" component={AddMemberScreen} options={slide} />
        {/* Screens a role can't use aren't even registered for it — the API enforces the same
            rules, this just keeps them out of reach in the UI. Managers run the team and its
            attendance only. */}
        {canManageTeam ? (
          <>
            <Stack.Screen name="EditCustomer" component={EditCustomerScreen} options={slide} />
            <Stack.Screen name="EditVehicle" component={EditVehicleScreen} options={slide} />
            <Stack.Screen name="Team" component={TeamScreen} options={slide} />
            <Stack.Screen name="Attendance" component={AttendanceScreen} options={slide} />
          </>
        ) : null}
        {isOwner ? (
          <>
            <Stack.Screen name="Reports" component={ReportsScreen} options={slide} />
            <Stack.Screen name="DayWashes" component={DayWashesScreen} options={slide} />
            <Stack.Screen name="Settings" component={SettingsScreen} options={slide} />
            <Stack.Screen name="StaffReport" component={StaffReportScreen} options={slide} />
            <Stack.Screen name="ErrorLog" component={ErrorLogScreen} options={slide} />
            <Stack.Screen name="BranchProfile" component={BranchProfileScreen} options={slide} />
            <Stack.Screen name="BranchVehicles" component={BranchVehiclesScreen} options={slide} />
            <Stack.Screen name="ServicePoints" component={ServicePointsScreen} options={slide} />
            <Stack.Screen name="PlaceForm" component={PlaceFormScreen} options={slide} />
            <Stack.Screen name="PlaceLive" component={PlaceLiveScreen} options={{ ...slide, gestureEnabled: false }} />
          </>
        ) : null}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
