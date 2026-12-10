// JSON-LD helpers: flatten every typed node, recognise LocalBusiness subtypes.

const LOCAL_TYPES = new Set(`LocalBusiness ProfessionalService HomeAndConstructionBusiness Plumber Electrician HVACBusiness
RoofingContractor GeneralContractor HousePainter Locksmith MovingCompany AutomotiveBusiness AutoRepair AutoDealer AutoBodyShop
AutoWash AutoPartsStore GasStation MotorcycleRepair Dentist MedicalBusiness Physician MedicalClinic Optician Pharmacy
Chiropractor Physiotherapy LegalService Attorney Notary FinancialService AccountingService InsuranceAgency AutomatedTeller
BankOrCreditUnion RealEstateAgent FoodEstablishment Restaurant Bakery CafeOrCoffeeShop BarOrPub Brewery Winery FastFoodRestaurant
IceCreamShop HealthAndBeautyBusiness BeautySalon HairSalon DaySpa NailSalon TattooParlor ExerciseGym SportsActivityLocation
HealthClub LodgingBusiness Hotel Motel BedAndBreakfast Store HomeGoodsStore HardwareStore PetStore FurnitureStore ClothingStore
ElectronicsStore Florist GardenStore JewelryStore BookStore BikeStore ShoeStore SportingGoodsStore TireShop ToyStore LiquorStore
GroceryStore ConvenienceStore MobilePhoneStore OfficeEquipmentStore PawnShop ChildCare DryCleaningOrLaundry EmergencyService
EmploymentAgency EntertainmentBusiness TravelAgency AnimalShelter VeterinaryCare SelfStorage ShoppingCenter RecyclingCenter
TouristInformationCenter LibrarySystem GovernmentOffice PostOffice ArchiveOrganization`.split(/\s+/).filter(Boolean));

export const typesOf = (node) => {
  const t = node && node['@type'];
  return (Array.isArray(t) ? t : t ? [t] : []).map((x) => String(x).replace(/^https?:\/\/schema\.org\//, ''));
};

export const isLocalType = (t) => LOCAL_TYPES.has(t) || /(Store|Shop|Contractor|Clinic|Agency|Salon|Restaurant)$/.test(t);

// every object with an @type anywhere in the parsed blocks (follows @graph, arrays, nested props)
export function flatten(blocks) {
  const out = [];
  const seen = new Set();
  const walk = (v, depth) => {
    if (!v || typeof v !== 'object' || depth > 12 || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) { v.forEach((x) => walk(x, depth + 1)); return; }
    if (v['@type']) out.push(v);
    for (const k of Object.keys(v)) if (k !== '@context') walk(v[k], depth + 1);
  };
  for (const b of blocks) if (b.ok) walk(b.data, 0);
  return out;
}

export const first = (v) => (Array.isArray(v) ? v[0] : v);
export const text = (v) => {
  v = first(v);
  if (v == null) return '';
  if (typeof v === 'object') return String(v.name || v['@id'] || v.url || '');
  return String(v);
};

export function addressOf(node) {
  const a = first(node && node.address);
  if (!a) return null;
  if (typeof a === 'string') return { street: a, city: '', region: '', zip: (a.match(/\b\d{5}\b/) || [''])[0] };
  return { street: text(a.streetAddress), city: text(a.addressLocality), region: text(a.addressRegion), zip: text(a.postalCode) };
}
