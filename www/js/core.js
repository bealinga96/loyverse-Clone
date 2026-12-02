'use strict';
/* ===== Core: utilities, storage, allergen detection, seed data ===== */

const USERS = {
  'admin2026': { pass: 'myAdmin26*',  role: 'admin' },
  'Staff26':   { pass: 'myStaff2026*', role: 'staff' }
};

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n, l = 2) => String(n).padStart(l, '0');
const peso = n => '₱' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dKey = d => { d = new Date(d); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const fmtDT = iso => iso ? new Date(iso).toLocaleString('en-PH', { year: 'numeric', month: 'short', day: '2-digit', hour: 'numeric', minute: '2-digit', hour12: true }) : '—';

/* ---------- Allergen detection (keyword based) ---------- */
const ALLERGEN_RULES = [
  ['Milk', /\b(milk|cream|butter|cheese|cheddar|parmesan|mozzarella|yogurt|yoghurt|whey|casein|latte|custard|creamer|condensed|evaporated|ghee|lactose)\b/],
  ['Eggs', /\b(egg|eggs|mayonnaise|mayo|meringue|albumen)\b/],
  ['Gluten (Wheat)', /\b(wheat|flour|bread|breadcrumbs|bun|buns|pasta|noodle|noodles|cake|biscuit|biscuits|cookie|cookies|croissant|pastry|dough|graham|cracker|crackers|barley|rye|oat|oats|malt|toast|waffle|pancake|tortilla|couscous)\b/],
  ['Soy', /\b(soy|soya|soybean|soybeans|tofu|tempeh|miso|edamame)\b/],
  ['Peanuts', /\b(peanut|peanuts|groundnut|groundnuts)\b/],
  ['Tree Nuts', /\b(almond|almonds|hazelnut|hazelnuts|walnut|walnuts|cashew|cashews|pecan|pecans|pistachio|pistachios|macadamia|macadamias|nut|nuts|nutella|praline)\b/],
  ['Fish', /\b(fish|tuna|salmon|anchovy|anchovies|cod|sardine|sardines|tilapia|bangus)\b/],
  ['Shellfish', /\b(shrimp|shrimps|prawn|prawns|crab|lobster|squid|clam|clams|mussel|mussels|oyster|oysters|scallop|scallops)\b/],
  ['Sesame', /\b(sesame|tahini)\b/],
  ['Mustard', /\bmustard\b/]
];
function detectAllergens(text) {
  const t = String(text || '').toLowerCase();
  const noMilk = t.replace(/\b(coconut|almond|soy|oat|rice) milk\b/g, ' ');
  const found = [];
  ALLERGEN_RULES.forEach(([name, rx]) => {
    if (rx.test(name === 'Milk' ? noMilk : t)) found.push(name);
  });
  return found;
}

/* ---------- EAN-13 barcode number ---------- */
function ean13(seq) {
  const base = '200' + String(seq).padStart(9, '0');
  let s = 0;
  for (let i = 0; i < 12; i++) s += (+base[i]) * (i % 2 ? 3 : 1);
  return base + ((10 - (s % 10)) % 10);
}

/* ---------- Seed data ---------- */
function seedData() {
  const cats = [['c-coffee', 'Coffee'], ['c-soda', 'Soda'], ['c-frappe', 'Frappe'], ['c-others', 'Others'],
                ['c-entree', 'Main Entree'], ['c-dessert', 'Dessert'], ['c-sides', 'Sides']].map(([id, name]) => ({ id, name }));
  const raw = [
    ['c-coffee', 'Americano', 90, 25, 50, 'Espresso shot, hot water'],
    ['c-coffee', 'Cafe Latte', 120, 40, 50, 'Espresso, steamed milk'],
    ['c-coffee', 'Caramel Macchiato', 140, 50, 50, 'Espresso, steamed milk, vanilla syrup, caramel drizzle'],
    ['c-coffee', 'Mocha', 135, 48, 50, 'Espresso, steamed milk, chocolate sauce, whipped cream'],
    ['c-soda', 'Lemon Soda', 85, 22, 40, 'Lemon juice, soda water, sugar syrup'],
    ['c-soda', 'Cola Float', 95, 30, 40, 'Cola, vanilla ice cream'],
    ['c-frappe', 'Java Chip Frappe', 160, 58, 40, 'Coffee, milk, ice, chocolate chips, whipped cream'],
    ['c-frappe', 'Matcha Frappe', 160, 60, 40, 'Matcha powder, milk, ice, sugar syrup, whipped cream'],
    ['c-frappe', 'Caramel Frappe', 155, 56, 40, 'Coffee, milk, ice, caramel sauce, whipped cream'],
    ['c-others', 'Hot Chocolate', 110, 35, 40, 'Cocoa, milk, sugar'],
    ['c-others', 'Iced Tea', 75, 15, 60, 'Black tea, lemon, sugar'],
    ['c-entree', 'Chicken Pesto Pasta', 220, 85, 25, 'Pasta, chicken breast, basil pesto, parmesan cheese, pine nuts, olive oil'],
    ['c-entree', 'Beef Tapa Rice Meal', 195, 80, 25, 'Beef tapa, garlic rice, fried egg, soy sauce, vinegar'],
    ['c-entree', 'Tuna Melt Sandwich', 180, 70, 25, 'Bread, tuna, mayonnaise, cheddar cheese'],
    ['c-dessert', 'Chocolate Lava Cake', 150, 55, 20, 'Flour, cocoa, butter, eggs, sugar, dark chocolate'],
    ['c-dessert', 'Cheesecake Slice', 140, 52, 20, 'Cream cheese, graham crackers, butter, eggs, sugar'],
    ['c-sides', 'French Fries', 90, 28, 40, 'Potato, vegetable oil, salt'],
    ['c-sides', 'Chicken Nuggets', 120, 45, 40, 'Chicken, flour, breadcrumbs, egg, vegetable oil']
  ];
  let n = 0;
  const products = raw.map(r => {
    n++;
    return { id: 'p' + n, sku: 'BUT-' + pad(n, 4), barcode: ean13(n), name: r[1], category: r[0],
             price: r[2], cost: r[3], stock: r[4], description: r[5], allergens: detectAllergens(r[5]) };
  });
  return { categories: cats, products, ingredients: [], sales: [], sessions: [], counters: { product: n, receipt: 0, ingredient: 0 } };
}

/* ---------- Breakfast & Brunch: Waffle / French Toast / Pancake + priced toppings (runs once) ---------- */
const BRUNCH_BASES = ['Waffle', 'French Toast', 'Pancake'];
const BRUNCH_TOPPINGS = [['Classic', 130], ['Biscoff', 185], ['Peanut Butter', 155], ['Salted Caramel', 175],
                         ['Ube Ganache', 195], ['Chocolate Chip', 175], ['Cinnamon Roll', 195], ["Cookie's & Cream", 185]];
function ensureBrunchSetup(d) {
  d.flags = d.flags || {};
  if (d.flags.brunch) return false;
  const cat = (rx, name, id) => { let k = d.categories.find(c => rx.test(String(c.name).trim())); if (!k) { k = { id, name }; d.categories.push(k); } return k; };
  const brunch = cat(/^breakfast\s*(&|and)?\s*brunch$/i, 'Breakfast & Brunch', 'c-brunch');
  const tops = cat(/^toppings?$/i, 'Toppings', 'c-toppings');
  const sku = new Set(d.products.map(p => String(p.sku).toLowerCase())), bcs = new Set(d.products.map(p => p.barcode));
  let seq = d.counters.product || 0;
  const make = (name, k, price) => {
    let n = seq + 1;
    while (sku.has(('BUT-' + pad(n, 4)).toLowerCase()) || bcs.has(ean13(n))) n++;
    seq = n; const s = 'BUT-' + pad(n, 4), bc = ean13(n); sku.add(s.toLowerCase()); bcs.add(bc);
    const p = { id: 'p' + Store.uid(), sku: s, barcode: bc, name, category: k.id, price, cost: 0, stock: 100, description: '', allergens: [], hc: false };
    d.products.push(p); return p;
  };
  const same = (p, name) => String(p.name).trim().toLowerCase() === name.toLowerCase();
  BRUNCH_BASES.forEach(nm => {
    let p = d.products.find(x => same(x, nm) && x.category === brunch.id) || make(nm, brunch, 0);
    if (!p.description) p.description = 'Choose your topping';
    p.tp = true; p.topping = false; p.hc = false; p.price = 0; delete p.priceHot; delete p.priceCold;
  });
  BRUNCH_TOPPINGS.forEach(([nm, price]) => {
    let p = d.products.find(x => same(x, nm) && x.category === tops.id) || make(nm, tops, price);
    p.topping = true; p.tp = false; p.hc = false; p.price = price;
  });
  d.counters.product = seq; d.flags.brunch = true;
  return true;
}

/* ---------- Premium Coffee: Hot / Cold priced items (runs once) ---------- */
const PREMIUM_COFFEE = [['Americano', 145, 165], ['Spanish Latte', 175, 185], ['Vanilla Latte', 155, 175], ['Salted Caramel', 175, 185],
                        ['Caramel Macchiato', 175, 185], ['Mocha Cheesecake', 175, 185], ['White Rabbit\u2122', 175, 185]];
const PREMIUM_SINGLE = [['Biscoff Latte\u2122', 185], ['Speculoos Latte\u2122', 175]];   // one price only (no Hot / Cold)
function ensurePremiumCoffeeSetup(d) {
  d.flags = d.flags || {};
  if (d.flags.premium) return false;
  let k = d.categories.find(c => /^premium\s*coffee$/i.test(String(c.name).trim()));
  if (!k) { k = { id: 'c-premium', name: 'Premium Coffee' }; d.categories.push(k); }
  const sku = new Set(d.products.map(p => String(p.sku).toLowerCase())), bcs = new Set(d.products.map(p => p.barcode));
  let seq = d.counters.product || 0;
  const same = (p, name) => String(p.name).trim().toLowerCase() === name.toLowerCase();
  const add = (name, price, hot, cold) => {
    // an item with this name already in Premium Coffee is updated, never duplicated
    let p = d.products.find(x => same(x, name) && x.category === k.id);
    if (!p) {
      let n = seq + 1;
      while (sku.has(('BUT-' + pad(n, 4)).toLowerCase()) || bcs.has(ean13(n))) n++;
      seq = n; const s = 'BUT-' + pad(n, 4), bc = ean13(n); sku.add(s.toLowerCase()); bcs.add(bc);
      p = { id: 'p' + Store.uid() + n, sku: s, barcode: bc, name, category: k.id, cost: 0, stock: 100, description: '', allergens: detectAllergens(name) };
      d.products.push(p);
    }
    p.price = price; p.tp = false; p.topping = false;
    if (hot != null) { p.hc = true; p.priceHot = hot; p.priceCold = cold; } else { p.hc = false; delete p.priceHot; delete p.priceCold; }
  };
  PREMIUM_COFFEE.forEach(([nm, hot, cold]) => add(nm, hot, hot, cold));
  PREMIUM_SINGLE.forEach(([nm, price]) => add(nm, price));
  d.counters.product = seq; d.flags.premium = true;
  return true;
}

/* ---------- Default menu (Butil Menu List + Premium Coffee) and its ingredients for the Stocks page (runs once) ---------- */
const MENU_ITEMS = [["Milk Tea","Taro",85,"Taro powder, black tea, fresh milk, creamer, sugar syrup, tapioca pearls, ice"],["Milk Tea","Taro Oreo",95,"Taro powder, black tea, fresh milk, creamer, Oreo cookies, sugar syrup, tapioca pearls, ice"],["Milk Tea","Matcha",95,"Matcha powder, fresh milk, creamer, sugar syrup, tapioca pearls, ice"],["Milk Tea","Mocha",85,"Black tea, chocolate powder, cocoa powder, fresh milk, creamer, sugar syrup, tapioca pearls, ice"],["Milk Tea","Hokkaido",85,"Black tea, Hokkaido milk tea powder or syrup, fresh milk, creamer, caramel syrup, tapioca pearls, ice"],["Milk Tea","Strawberry Chocolate",95,"Black tea, strawberry syrup, chocolate syrup, fresh milk, creamer, sugar syrup, tapioca pearls, ice"],["Milk Tea","Brown Sugar Milk Tea",85,"Black tea, fresh milk, brown sugar syrup, brown sugar tapioca pearls, ice"],["Milk Tea","Winter Melon",85,"Black tea, winter melon syrup, fresh milk, creamer, tapioca pearls, ice"],["Non-Coffee","Masala Chai",195,"Black tea, fresh milk, cinnamon, cardamom, cloves, ginger, black pepper, sugar, water"],["Non-Coffee","Creamy Golden Latte",200,"Fresh milk, turmeric powder, ginger powder, cinnamon powder, honey, black pepper, ice"],["Non-Coffee","Infused Tea",120,"Tea leaves or tea bags, fresh fruit slices, herbs, honey or sugar syrup, water, ice"],["Matcha Mania","Classic Matcha",165,"Matcha powder, fresh milk, hot water, sugar syrup, ice"],["Matcha Mania","Matcha Nutella",175,"Matcha powder, Nutella hazelnut spread, fresh milk, hot water, sugar syrup, ice"],["Matcha Mania","Cocoa Matcha",175,"Matcha powder, cocoa powder, fresh milk, chocolate syrup, hot water, sugar syrup, ice"],["Matcha Mania","Strawberry Matcha",175,"Matcha powder, strawberry puree, fresh milk, hot water, sugar syrup, ice"],["Matcha Mania","Oreo Matcha",175,"Matcha powder, Oreo cookies, fresh milk, hot water, sugar syrup, whipped cream, ice"],["Matcha Mania","Sea Salt Matcha",175,"Matcha powder, fresh milk, sea salt cream foam, whipping cream, sugar syrup, hot water, ice"],["Soda Splash","Blue Curacao Soda",65,"Non-alcoholic blue curacao syrup, soda water, lemon juice, ice, lemon slices"],["Soda Splash","Lychee Soda",65,"Lychee syrup, lychee fruit, soda water, lemon juice, ice"],["Soda Splash","Honey Lime Soda",65,"Honey, fresh lime juice, soda water, lime slices, ice"],["Soda Splash","Blue Raspberry Soda",75,"Blue raspberry syrup, soda water, lemon juice, ice"],["Soda Splash","Galaxy Soda",85,"Non-alcoholic blue curacao syrup, grenadine syrup, butterfly pea tea, soda water, lemon juice, ice"],["Soda Splash","Passion Fruit Soda",75,"Passion fruit syrup or puree, soda water, lemon juice, passion fruit pulp, ice"],["Frappe","Java Chips",175,"Espresso, fresh milk, chocolate syrup, chocolate chips, frappe base powder, whipped cream, ice"],["Frappe","Vanilla",155,"Fresh milk, vanilla syrup, vanilla powder, frappe base powder, whipped cream, ice"],["Frappe","Matcha",155,"Matcha powder, fresh milk, frappe base powder, sugar syrup, whipped cream, ice"],["Frappe","Strawberry",155,"Strawberry syrup, strawberry puree, fresh milk, frappe base powder, whipped cream, ice"],["Frappe","Oreo Frappe",165,"Oreo cookies, fresh milk, chocolate syrup, frappe base powder, whipped cream, ice"],["Frappe","Cookies & Cream",165,"Oreo cookies, fresh milk, vanilla syrup, cream or frappe base powder, whipped cream, ice"],["Frappe","Caramel Cheesecake",175,"Caramel syrup, cheesecake-flavored syrup, fresh milk, cream cheese, frappe base powder, whipped cream, crushed graham crackers, ice"],["Pasta","Spagetti Bolognese",235,"Spaghetti pasta, ground beef, tomato sauce, tomato paste, onion, garlic, carrots, olive oil, Italian seasoning, parmesan cheese, salt, black pepper"],["Pasta","Carbonara",225,"Spaghetti pasta, bacon, all-purpose cream, egg yolks, parmesan cheese, garlic, butter, salt, black pepper"],["Pasta","Shrimp Aglio E Olio",245,"Spaghetti pasta, shrimp, olive oil, garlic, chili flakes, parsley, lemon juice, salt, black pepper, parmesan cheese"],["Pasta","Creamy Pesto Chicken",235,"Pasta, chicken breast, basil pesto, all-purpose cream, garlic, olive oil, parmesan cheese, fresh milk, salt, black pepper"],["Sandwich","Summer's Lounge Signature Patty Melt Burger",245,"Ground beef patty, burger bun or toasted bread, cheddar cheese, mozzarella cheese, caramelized onions, butter, mayonnaise, ketchup, mustard, salt, black pepper"],["Sandwich","Spam & Egg Sandwich",175,"Spam luncheon meat, eggs, sandwich bread, mayonnaise, cheese, butter, salt, black pepper"],["Sandwich","Pan-Grilled Cheese",145,"Sandwich bread, cheddar cheese, mozzarella cheese, butter"],["Sandwich","Lucky Breakfast Burrito",175,"Flour tortilla, scrambled eggs, sausage or bacon, potatoes or hash browns, cheddar cheese, onions, bell peppers, mayonnaise or salsa, salt, black pepper"],["Rice Meal","Lumpia (Pork)",150,"Ground pork, lumpia wrappers, carrots, onions, garlic, spring onions, egg, soy sauce, salt, black pepper, cooking oil"],["Rice Meal","Wings",155,"Chicken wings, garlic powder, onion powder, salt, black pepper, all-purpose flour, cornstarch, cooking oil, choice of sauce"],["Rice Meal","Salt & Pepperr Crispy Shirmp",180,"Shrimp, cornstarch, all-purpose flour, garlic, onions, bell peppers, chili peppers, salt, black pepper, cooking oil"],["Rice Meal","Signature Honey Garlic Chicken",175,"Chicken pieces, honey, garlic, soy sauce, brown sugar, cornstarch, vinegar, sesame seeds, spring onions, cooking oil, black pepper"],["Rice Meal","BBQ Pork Bowl Kimchi",175,"Pork slices, steamed rice, kimchi, soy sauce, brown sugar, garlic, sesame oil, Korean BBQ sauce, spring onions, sesame seeds, black pepper"],["For Sharing","Bulachao (Bulalo + Chaolong)",550,"Beef shank, beef bones, beef broth, flat rice noodles, onions, garlic, ginger, star anise, cinnamon, fish sauce, spring onions, pechay, chili, salt, black pepper"],["For Sharing","Loaded Bangus",350,"Boneless bangus, garlic, onions, tomatoes, bell peppers, mayonnaise, cheese, calamansi juice, cooking oil, salt, black pepper"],["For Sharing","Signature Caldereta",350,"Beef, tomato sauce, tomato paste, liver spread, potatoes, carrots, bell peppers, onions, garlic, green peas, cheese, beef broth, cooking oil, salt, black pepper"],["Other","Plain Rice",20,"White rice, water"],["Other","Garlic Rice",25,"Cooked white rice, garlic, cooking oil or butter, salt"],["Other","Fries",70,"Potatoes or frozen French fries, cooking oil, salt, optional seasoning powder"],["Other","Fried Egg",20,"Chicken egg, cooking oil or butter, salt, black pepper"],["All Day Breakfast","Tapsilog",195,"Beef tapa, cooked white rice, garlic, fried egg, soy sauce, calamansi juice, sugar, black pepper, cooking oil"],["All Day Breakfast","Tosilog",165,"Pork tocino, cooked white rice, garlic, fried egg, sugar, soy sauce, vinegar, cooking oil"],["All Day Breakfast","Cornsilog",185,"Corned beef, cooked white rice, garlic, onions, fried egg, cooking oil, salt, black pepper"],["All Day Breakfast","Bangsilog",195,"Boneless bangus, cooked white rice, garlic, fried egg, calamansi juice, vinegar, salt, black pepper, cooking oil"],["All Day Breakfast","Spamsilog",135,"Spam luncheon meat, cooked white rice, garlic, fried egg, cooking oil"],["All Day Breakfast","Longsilog",180,"Pork longganisa, cooked white rice, garlic, fried egg, cooking oil"],["All Day Breakfast","Ube Champorado",190,"Glutinous rice, ube halaya or ube flavoring, sugar, water, coconut milk, evaporated milk, salt"],["All Day Breakfast","Hershey's Champorado",190,"Glutinous rice, Hershey's cocoa powder or chocolate syrup, sugar, water, evaporated milk, fresh milk, salt"]];   // [category, name, price, description]
const PREMIUM_DESC = [["Americano",145,165,"Espresso, filtered water, ice (optional)"],["Spanish Latte",175,185,"Espresso, fresh milk, sweetened condensed milk, ice"],["Vanilla Latte",155,175,"Espresso, fresh milk, vanilla syrup, ice"],["Salted Caramel",175,185,"Espresso, fresh milk, salted caramel syrup or sauce, sea salt (if needed), ice"],["Caramel Macchiato",175,185,"Espresso, fresh milk, vanilla syrup, caramel drizzle, ice"],["Speculoos Latte™",175,null,"Espresso, fresh milk, speculoos cookie butter or syrup, crushed speculoos cookies, ice"],["Mocha Cheesecake",175,185,"Espresso, fresh milk, chocolate sauce, cream cheese or cheesecake-flavored syrup, whipped cream (optional), ice"],["White Rabbit™",175,185,"Espresso, fresh milk, White Rabbit milk candy or White Rabbit-flavored syrup, condensed milk (optional), ice"],["Biscoff Latte™",185,null,"Espresso, fresh milk, Lotus Biscoff spread, crushed Biscoff biscuits, ice"]];   // [name, hot, iced, description] (description of the Premium Coffee items)
const MENU_INGREDIENTS = ["All-purpose cream","All-purpose flour","Bacon","Basil pesto","Beef","Beef bones","Beef broth","Beef shank","Beef tapa","Bell peppers","Black pepper","Black tea","Blue curacao syrup (non-alcoholic)","Blue raspberry syrup","Boneless bangus","Brown sugar","Brown sugar syrup","Brown sugar tapioca pearls","Burger bun","Butter","Butterfly pea tea","Calamansi juice","Caramel drizzle","Caramel syrup","Cardamom","Carrots","Cheddar cheese","Cheese","Cheesecake-flavored syrup","Chicken breast","Chicken pieces","Chicken wings","Chili flakes","Chili peppers","Chocolate chips","Chocolate powder","Chocolate sauce","Chocolate syrup","Cinnamon","Cinnamon powder","Cloves","Cocoa powder","Coconut milk","Condensed milk","Cooked white rice","Cooking oil","Corned beef","Cornstarch","Cream","Cream cheese","Creamer","Crushed Biscoff biscuits","Crushed graham crackers","Crushed speculoos cookies","Egg yolks","Eggs","Espresso","Evaporated milk","Fish sauce","Flat rice noodles","Flour tortilla","Frappe base powder","Fresh fruit slices","Fresh lime juice","Fresh milk","Frozen French fries","Garlic","Garlic powder","Ginger","Ginger powder","Glutinous rice","Green peas","Grenadine syrup","Ground beef","Ground beef patty","Ground pork","Hash browns","Herbs","Hershey's cocoa powder","Hokkaido milk tea powder","Hokkaido milk tea syrup","Honey","Ice","Italian seasoning","Ketchup","Kimchi","Korean BBQ sauce","Lemon juice","Lemon slices","Lime slices","Liver spread","Lotus Biscoff spread","Lumpia wrappers","Lychee fruit","Lychee syrup","Matcha powder","Mayonnaise","Mozzarella cheese","Mustard","Nutella hazelnut spread","Olive oil","Onion powder","Onions","Oreo cookies","Parmesan cheese","Parsley","Passion fruit pulp","Passion fruit puree","Passion fruit syrup","Pechay","Pork longganisa","Pork slices","Pork tocino","Potatoes","Salsa","Salt","Salted caramel sauce","Salted caramel syrup","Sandwich bread","Sausage","Sea salt","Sea salt cream foam","Seasoning powder","Sesame oil","Sesame seeds","Shrimp","Soda water","Soy sauce","Spaghetti pasta","Spam luncheon meat","Speculoos cookie butter","Speculoos syrup","Spring onions","Star anise","Strawberry puree","Strawberry syrup","Sugar","Sugar syrup","Sweetened condensed milk","Tapioca pearls","Taro powder","Tea bags","Tea leaves","Tomato paste","Tomato sauce","Tomatoes","Turmeric powder","Ube flavoring","Ube halaya","Vanilla powder","Vanilla syrup","Vinegar","Whipped cream","Whipping cream","White Rabbit milk candy","White Rabbit-flavored syrup","Wing sauce","Winter melon syrup"];
function ensureMenuSetup(d) {
  d.flags = d.flags || {};
  if (d.flags.menu2) return false;
  const key = s => String(s).replace(/\s+/g, ' ').trim().toLowerCase();
  const sku = new Set(d.products.map(p => String(p.sku).toLowerCase())), bcs = new Set(d.products.map(p => p.barcode));
  let seq = d.counters.product || 0;
  const catId = new Map(d.categories.map(c => [key(c.name), c.id]));
  const cat = name => {
    const k = key(name); if (catId.has(k)) return catId.get(k);
    const id = 'c-' + Store.uid() + catId.size; d.categories.push({ id, name: String(name).replace(/\s+/g, ' ').trim() }); catId.set(k, id); return id;
  };
  const find = (name, cid) => d.products.find(x => key(x.name) === key(name) && x.category === cid);
  // 1. Premium Coffee: fill in the ingredient descriptions of the items added earlier
  const pc = cat('Premium Coffee');
  PREMIUM_DESC.forEach(([nm, hot, cold, desc]) => {
    let p = find(nm, pc);
    if (!p) {
      let n = seq + 1; while (sku.has(('BUT-' + pad(n, 4)).toLowerCase()) || bcs.has(ean13(n))) n++;
      seq = n; const s = 'BUT-' + pad(n, 4), bc = ean13(n); sku.add(s.toLowerCase()); bcs.add(bc);
      p = { id: 'p' + Store.uid() + n, sku: s, barcode: bc, name: nm, category: pc, cost: 0, stock: 100, price: hot, description: '', allergens: [] };
      if (cold != null) { p.hc = true; p.priceHot = hot; p.priceCold = cold; } else p.hc = false;
      d.products.push(p);
    }
    if (!p.description) { p.description = desc; p.allergens = detectAllergens(desc); }
  });
  // 2. Menu list: add every item in its own category (existing items are never changed or duplicated)
  MENU_ITEMS.forEach(([cn, nm, price, desc]) => {
    const cid = cat(cn); let p = find(nm, cid);
    if (p) { if (!p.description) { p.description = desc; p.allergens = detectAllergens(desc); } return; }
    let n = seq + 1; while (sku.has(('BUT-' + pad(n, 4)).toLowerCase()) || bcs.has(ean13(n))) n++;
    seq = n; const s = 'BUT-' + pad(n, 4), bc = ean13(n); sku.add(s.toLowerCase()); bcs.add(bc);
    d.products.push({ id: 'p' + Store.uid() + n, sku: s, barcode: bc, name: nm, category: cid, price, cost: 0, stock: 100, description: desc, allergens: detectAllergens(desc), hc: false });
  });
  d.counters.product = seq;
  // 3. Ingredients -> Stocks page (an ingredient that already exists keeps its quantity)
  d.ingredients = d.ingredients || [];
  const haveI = new Set(d.ingredients.map(i => key(i.name))), isku = new Set(d.ingredients.map(i => String(i.sku).toLowerCase()));
  let no = d.counters.ingredient || d.ingredients.reduce((a, i) => Math.max(a, i.no || 0), 0);
  MENU_INGREDIENTS.forEach(nm => {
    if (haveI.has(key(nm))) return;
    no++; let s = 'ING-' + pad(no, 4); while (isku.has(s.toLowerCase())) { no++; s = 'ING-' + pad(no, 4); }
    isku.add(s.toLowerCase()); haveI.add(key(nm));
    d.ingredients.push({ id: 'i' + Store.uid() + no, no, sku: s, name: nm, qty: 0, unit: '', exp: '', auto: false, uses: [] });
  });
  d.counters.ingredient = no; d.flags.menu2 = true;
  return true;
}

/* ---------- Remove the original "Coffee" category and its 4 sample items (runs once) ---------- */
function ensureNoCoffeeCategory(d) {
  d.flags = d.flags || {};
  if (d.flags.noCoffee) return false;
  d.flags.noCoffee = true;
  const k = d.categories.find(c => c.id === 'c-coffee' && String(c.name).trim().toLowerCase() === 'coffee');
  if (!k) return true;
  const samples = new Set(['Americano', 'Cafe Latte', 'Caramel Macchiato', 'Mocha']);
  const gone = new Set(d.products.filter(p => p.category === k.id && /^p[1-4]$/.test(p.id) && samples.has(p.name)).map(p => p.id));
  d.products = d.products.filter(p => !gone.has(p.id));
  (d.ingredients || []).forEach(g => { if (Array.isArray(g.uses)) g.uses = g.uses.filter(u => !gone.has(u.pid)); });
  // only drop the category itself when nothing of the user's is left inside it
  if (!d.products.some(p => p.category === k.id)) d.categories = d.categories.filter(c => c.id !== k.id);
  return true;
}

/* ---------- Store (localStorage, fully offline) ---------- */
const Store = {
  key: 'butil_pos_v1',
  data: null,
  load() {
    try { this.data = JSON.parse(localStorage.getItem(this.key)); } catch (e) { this.data = null; }
    if (!this.data || !this.data.products) { this.data = seedData(); this.save(); }
    // migrate data saved by older versions (adds the Stocks / ingredients table)
    const d = this.data; let changed = false;
    if (!Array.isArray(d.ingredients)) { d.ingredients = []; changed = true; }
    if (!d.counters) { d.counters = { product: d.products.length, receipt: 0 }; changed = true; }
    if (typeof d.counters.ingredient !== 'number') { d.counters.ingredient = d.ingredients.reduce((a, i) => Math.max(a, i.no || 0), 0); changed = true; }
    if (ensureBrunchSetup(d)) changed = true;
    if (ensurePremiumCoffeeSetup(d)) changed = true;
    if (ensureMenuSetup(d)) changed = true;
    if (ensureNoCoffeeCategory(d)) changed = true;
    if (changed) this.save();
  },
  save() {
    try { localStorage.setItem(this.key, JSON.stringify(this.data)); }
    catch (e) { alert('Storage error: could not save data. Free up device storage.'); }
    if (window.Cloud && window.Cloud.touch) window.Cloud.touch();      // cloud sync (only does anything once signed in)
  },
  uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
};


/* ---------- Screen auto-detect: size class + orientation ----------
   Sets data-dev / data-orient / data-nav / data-cart / data-short on <html> and the
   CSS variables --app-h (usable height) and --cart-w. The stylesheet reacts to these,
   so the layout follows the device automatically, including when it is rotated. */
const ScreenFit = (function () {
  const root = document.documentElement;
  const info = { w: 0, h: 0, orient: '', dev: '', nav: '', cart: '', short: false };
  let timer = null;

  function orientation() {
    try { const t = screen.orientation && screen.orientation.type; if (t) return t.indexOf('landscape') === 0 ? 'landscape' : 'portrait'; } catch (e) {}
    if (typeof window.orientation === 'number') return Math.abs(window.orientation) === 90 ? 'landscape' : 'portrait';
    return window.innerWidth > window.innerHeight ? 'landscape' : 'portrait';
  }
  function typing() {            // true while the on-screen keyboard is probably open
    const a = document.activeElement;
    return !!a && (a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' ||
      (a.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|range|file)$/.test(a.type)));
  }
  function apply(force) {
    const w = Math.round(window.innerWidth || root.clientWidth), h = Math.round(window.innerHeight || root.clientHeight);
    const o = orientation();
    root.style.setProperty('--app-h', h + 'px');
    // keyboard popped up (height shrank, width and rotation unchanged): keep the current layout
    if (!force && info.w && o === info.orient && w === info.w && h < info.h && typing()) return;

    const minSide = Math.min(w, h);
    const dev = minSide < 600 ? 'phone' : minSide < 900 ? 'tablet' : 'desktop';
    const nav = (w >= 900 && h >= 560) ? 'full' : (o === 'landscape' && w >= 720) ? 'rail' : 'drawer';
    const cart = (w >= 900 || (o === 'landscape' && w >= 720)) ? 'side' : 'sheet';
    const short = h < 560;

    const before = [info.w, info.h, info.orient, info.dev, info.nav, info.cart, info.short].join();
    Object.assign(info, { w, h, orient: o, dev, nav, cart, short });
    root.setAttribute('data-dev', dev);
    root.setAttribute('data-orient', o);
    root.setAttribute('data-nav', nav);
    root.setAttribute('data-cart', cart);
    root.setAttribute('data-short', short ? '1' : '0');
    root.style.setProperty('--cart-w', (w >= 1100 ? 380 : w >= 900 ? 350 : 300) + 'px');
    if (before !== [info.w, info.h, info.orient, info.dev, info.nav, info.cart, info.short].join()) {
      try { window.dispatchEvent(new CustomEvent('screenfit', { detail: info })); } catch (e) {}
    }
  }
  function schedule(force, delay) { clearTimeout(timer); timer = setTimeout(() => apply(force), delay == null ? 60 : delay); }

  window.addEventListener('resize', () => schedule(false));
  window.addEventListener('orientationchange', () => schedule(true, 250));
  try { screen.orientation.addEventListener('change', () => schedule(true, 250)); } catch (e) {}
  apply(true);
  return info;
})();
