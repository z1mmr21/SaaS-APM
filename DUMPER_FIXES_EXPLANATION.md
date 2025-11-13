# Unreal Engine Object Dumper - Анализ проблем и решения

## Проблемы в оригинальном коде

### 1. **Ошибки чтения имен (`read_error_struct1`, `read_error_header`)**

**Проблема:**
```cpp
// Оригинальный код
static std::string FNameToString(uint64_t object, const DumperConfig& cfg, uint64_t fname_addr)
{
    uint32_t idx = ReadU32(fname_addr);
    uint32_t num = ReadU32(fname_addr + 4);
    if (!cfg.resolve_name) return "<NoResolver>";
    return cfg.resolve_name(idx, num);  // Возвращает мусор
}
```

**Причины:**
- Нет валидации прочитанных `idx` и `num`
- Нет проверки указателей перед чтением
- `resolve_name` может возвращать ошибки, которые не обрабатываются

**Решение:**
```cpp
static std::string FNameToString(uint64_t object, const DumperConfig& cfg, uint64_t fname_addr)
{
    if (!IsValidPointer(fname_addr)) {
        return "<InvalidFName>";
    }

    uint32_t idx = ReadU32(fname_addr);
    uint32_t num = ReadU32(fname_addr + 4);

    // Валидация индекса
    if (idx == 0 || idx == 0xFFFFFFFF) {
        return "None";
    }

    if (!cfg.resolve_name) {
        return "<NoResolver>";
    }

    std::string result = cfg.resolve_name(idx, num);

    // Фильтрация мусора
    if (result.empty() || result.find('\0') != std::string::npos) {
        return "None";
    }

    return result;
}
```

---

### 2. **Пути к ассетам вместо типов (`/Game/Pioneer/Audio/...`)**

**Проблема:**
```cpp
class NetDriver : public Object {
public:
    /Game/Pioneer/Online/GenericMedia/DA_Persistence_GenericMedia_RaiderCamps_Portrait NetConnectionClassName; // Неправильно!
};
```

**Причина:**
FName в некоторых случаях хранит полные пути к ассетам, а не имена типов.

**Решение:**
```cpp
static std::string FNameToString(uint64_t object, const DumperConfig& cfg, uint64_t fname_addr)
{
    // ... предыдущий код ...

    std::string result = cfg.resolve_name(idx, num);

    // НОВОЕ: Проверяем не является ли это путем к ассету
    if (result.find("/Game/") == 0 || result.find("/Script/") == 0 || result.find("/Engine/") == 0) {
        // Это путь, возвращаем только последнюю часть
        size_t lastSlash = result.find_last_of('/');
        if (lastSlash != std::string::npos && lastSlash + 1 < result.size()) {
            return result.substr(lastSlash + 1);
        }
    }

    return result;
}
```

---

### 3. **`TArray<Unknown>` для битовых полей**

**Проблема:**
```cpp
class TextureRenderTarget2D : public TextureRenderTarget {
public:
    TArray<Unknown> bForceLinearGamma; // 0x212 (1)  - Должно быть bool!
    TArray<Unknown> bHDR; // 0x212 (1)
};
```

**Причина:**
- BoolProperty может быть битовым полем (bitfield) с размером 1 байт
- Оригинальный код не различает обычные bool и битовые поля
- Неверная обработка `BoolProperty`

**Решение:**
```cpp
static void CollectClassProperties(uint64_t class_addr, const DumperConfig& cfg,
    std::vector<UnrealDump::PropertyInfo>& out)
{
    // ... код сбора свойств ...

    // НОВОЕ: Проверка на битовое поле
    std::string field_class = GetFFieldClassName(f, cfg);
    if (field_class == "BoolProperty") {
        // BoolProperty может быть битовым или нативным bool
        uint8_t byte_offset = ReadU32(f + 0x78); // ByteOffset
        uint8_t byte_mask = ReadU32(f + 0x79);   // ByteMask
        uint8_t field_size = ReadU32(f + 0x7A);  // FieldSize

        if (byte_mask != 0xFF) {
            // Это битовое поле
            p.is_bitfield = true;
            int bit_pos = 0;
            for (int i = 0; i < 8; i++) {
                if (byte_mask & (1 << i)) {
                    bit_pos = i;
                    break;
                }
            }
            p.bitfield_offset = bit_pos;
            p.type_name = "bool";
        }
    }
}
```

И в выводе:
```cpp
if (p.is_bitfield && p.bitfield_offset >= 0) {
    cpp << " : 1"; // Битовое поле
}
```

---

### 4. **Неправильная обработка FFieldClass vs UClass**

**Проблема:**
```cpp
static std::string GetPropertyTypeName(uint64_t ffield_addr, const DumperConfig& cfg)
{
    uint64_t class_private = ReadU64(ffield_addr + OFFSET_FFIELD_CLASS_PRIVATE);
    if (!class_private)
        return "Unknown";

    // ОШИБКА: Используем GetObjectShortName для FFieldClass
    std::string class_name = GetObjectShortName(class_private, cfg);
    // ...
}
```

**Причина:**
- `FField.ClassPrivate` указывает на `FFieldClass`, а не на `UClass`
- `FFieldClass` - это не UObject, поэтому DecryptClass/DecryptOuter к нему не применимы
- Но FFieldClass все равно имеет `Name` по тому же оффсету

**Решение:**
```cpp
static std::string GetFFieldClassName(uint64_t ffield_addr, const DumperConfig& cfg)
{
    if (!IsValidPointer(ffield_addr)) {
        return "Unknown";
    }

    // FField.ClassPrivate это указатель на FFieldClass, а не UClass
    uint64_t class_private = ReadU64(ffield_addr + OFFSET_FFIELD_CLASS_PRIVATE);
    if (!IsValidPointer(class_private)) {
        if (cfg.enable_debug_log) {
            printf("[!] Invalid FFieldClass at FField 0x%llX\n", (unsigned long long)ffield_addr);
        }
        return "Unknown";
    }

    // FFieldClass тоже имеет Name по оффсету OFFSET_NAME_PRIVATE
    // НО не используем DecryptClass!
    std::string class_name = FNameToString(class_private, cfg, class_private + OFFSET_NAME_PRIVATE);

    if (cfg.enable_debug_log && (class_name.empty() || class_name == "None")) {
        printf("[!] FFieldClass has invalid name at 0x%llX\n", (unsigned long long)class_private);
    }

    return class_name;
}
```

---

### 5. **Отсутствие валидации указателей**

**Проблема:**
```cpp
static inline uint32_t ReadU32(uint64_t addr) { return ReadMemory<uint32_t>(addr); }
static inline uint64_t ReadU64(uint64_t addr) { return ReadMemory<uint64_t>(addr); }
```

Нет проверки что адрес валиден, что приводит к чтению мусора из невалидных адресов.

**Решение:**
```cpp
static inline bool IsValidPointer(uint64_t addr) {
    // Базовая валидация указателей
    return addr >= 0x10000 && addr < 0x7FFFFFFFFFFF;
}

static inline uint32_t ReadU32(uint64_t addr) {
    if (!IsValidPointer(addr)) return 0;
    return ReadMemory<uint32_t>(addr);
}

static inline uint64_t ReadU64(uint64_t addr) {
    if (!IsValidPointer(addr)) return 0;
    return ReadMemory<uint64_t>(addr);
}
```

---

### 6. **Неправильные оффсеты для различных типов свойств**

**Проблема:**
```cpp
if (class_name == "ArrayProperty")
{
    uint64_t inner = ReadU64(ffield_addr + 0x70); // Inner - может быть неверный оффсет
    // ...
}
```

**Причина:**
- Оффсеты для `Inner`, `PropertyClass`, `KeyProp`, `ValueProp` и других полей могут отличаться
- В разных версиях UE оффсеты могут меняться

**Решение:**
```cpp
// Определяем константы для всех оффсетов
constexpr uintptr_t OFFSET_PROPERTY_CLASS = 0x70;     // Для ObjectProperty
constexpr uintptr_t OFFSET_ARRAY_INNER = 0x70;        // Для ArrayProperty
constexpr uintptr_t OFFSET_MAP_KEY_PROP = 0x70;       // Для MapProperty
constexpr uintptr_t OFFSET_MAP_VALUE_PROP = 0x78;     // Для MapProperty
constexpr uintptr_t OFFSET_ENUM_ENUM = 0x70;          // Для EnumProperty

// И используем их в коде
if (class_name == "ArrayProperty")
{
    uint64_t inner = ReadU64(ffield_addr + OFFSET_ARRAY_INNER);
    if (IsValidPointer(inner)) {
        std::string inner_type = GetPropertyTypeName(inner, cfg);
        if (!inner_type.empty() && inner_type != "Unknown") {
            return "TArray<" + inner_type + ">";
        }
    }
    return "TArray<Unknown>";
}
```

---

### 7. **Отсутствие обработки дополнительных типов свойств**

**Оригинальный код пропускает:**
- SetProperty
- DelegateProperty
- InterfaceProperty
- FieldPathProperty
- Различные числовые типы (Int8, UInt32, Int64, etc.)

**Решение:**
```cpp
// Все примитивные типы
if (class_name == "Int8Property")   return "int8_t";
if (class_name == "ByteProperty")   return "uint8_t";
if (class_name == "Int16Property")  return "int16_t";
if (class_name == "UInt16Property") return "uint16_t";
if (class_name == "IntProperty")    return "int32_t";
if (class_name == "UInt32Property") return "uint32_t";
if (class_name == "Int64Property")  return "int64_t";
if (class_name == "UInt64Property") return "uint64_t";

// SetProperty
if (class_name == "SetProperty")
{
    uint64_t element = ReadU64(ffield_addr + 0x70);
    if (IsValidPointer(element)) {
        std::string elem_type = GetPropertyTypeName(element, cfg);
        if (!elem_type.empty() && elem_type != "Unknown") {
            return "TSet<" + elem_type + ">";
        }
    }
    return "TSet<Unknown>";
}

// Delegate types
if (class_name == "DelegateProperty") return "FDelegate";
if (class_name == "MulticastDelegateProperty") return "FMulticastDelegate";
if (class_name == "MulticastInlineDelegateProperty") return "FMulticastInlineDelegate";
if (class_name == "MulticastSparseDelegateProperty") return "FMulticastSparseDelegate";

// InterfaceProperty
if (class_name == "InterfaceProperty")
{
    uint64_t interface_class = ReadU64(ffield_addr + 0x70);
    if (IsValidPointer(interface_class)) {
        std::string iface_name = GetObjectShortName(interface_class, cfg);
        if (!iface_name.empty() && iface_name != "None") {
            return "TScriptInterface<" + iface_name + ">";
        }
    }
    return "FScriptInterface";
}

// FieldPathProperty
if (class_name == "FieldPathProperty") return "TFieldPath";
```

---

### 8. **Отсутствие защиты от бесконечных циклов**

**Проблема:**
```cpp
while (f)
{
    // ... обработка ...
    f = ReadU64(f + OFFSET_NEXT_FFIELD);
}
```

Если цепочка FField циклична, это приведет к бесконечному циклу.

**Решение:**
```cpp
uint64_t f = ReadU64(class_addr + OFFSET_CHILD_PROPERTIES);
int field_count = 0;
std::unordered_set<uint64_t> visited_fields;

while (IsValidPointer(f) && field_count < 1000) // Защита от бесконечных циклов
{
    if (!visited_fields.insert(f).second) {
        if (cfg.enable_debug_log) {
            printf("[!] FField loop detected at 0x%llX\n", (unsigned long long)f);
        }
        break;
    }

    // ... обработка ...
    f = ReadU64(f + OFFSET_NEXT_FFIELD);
    field_count++;
}
```

---

### 9. **Неправильная фильтрация классов**

**Проблема:**
```cpp
if (object_name.empty() || object_name == "None" || object_name.starts_with("SKEL_"))
    continue;
```

**Причина:**
Пропущены другие типы временных/служебных классов:
- `REINST_` - переустановленные классы
- `TRASHCLASS_` - удаленные классы
- `Invalid` - невалидные имена

**Решение:**
```cpp
if (object_name.empty() || object_name == "None" ||
    object_name == "Invalid" || object_name.starts_with("SKEL_") ||
    object_name.starts_with("REINST_") || object_name.starts_with("TRASHCLASS_"))
    continue;
```

---

### 10. **Отсутствие логирования для отладки**

**Проблема:**
Когда что-то идет не так, невозможно понять где именно.

**Решение:**
Добавлена опция `enable_debug_log` в `DumperConfig` и логирование во всех критических местах:

```cpp
if (cfg.enable_debug_log) {
    printf("[!] Invalid FFieldClass at FField 0x%llX\n", (unsigned long long)ffield_addr);
}
```

---

## Дополнительные улучшения

### 1. **Правильное форматирование вывода**

Добавлены комментарии с оффсетами и размерами:
```cpp
cpp << "    " << p.type_name << " " << p.name;
if (p.is_bitfield && p.bitfield_offset >= 0) {
    cpp << " : 1"; // Битовое поле
}
cpp << "; // Offset: 0x" << std::hex << p.offset
    << ", Size: 0x" << p.size << std::dec << "\n";
```

### 2. **Улучшенная обработка EnumProperty**

EnumProperty имеет `UnderlyingProp` (обычно ByteProperty), который используется как fallback:
```cpp
if (class_name == "EnumProperty")
{
    uint64_t enum_addr = ReadU64(ffield_addr + OFFSET_ENUM_ENUM);
    if (IsValidPointer(enum_addr)) {
        std::string enum_name = GetObjectShortName(enum_addr, cfg);
        if (!enum_name.empty() && enum_name != "None" && enum_name != "Invalid") {
            return enum_name;
        }
    }

    // EnumProperty имеет UnderlyingProp (обычно ByteProperty)
    uint64_t underlying = ReadU64(ffield_addr + 0x78);
    if (IsValidPointer(underlying)) {
        return GetPropertyTypeName(underlying, cfg);
    }

    return "uint8_t";
}
```

### 3. **Правильная обработка ObjectProperty подтипов**

Различные типы ObjectProperty правильно обрабатываются:
```cpp
if (class_name == "ObjectProperty" ||
    class_name == "ObjectPropertyBase" ||
    class_name == "WeakObjectProperty" ||
    class_name == "LazyObjectProperty" ||
    class_name == "SoftObjectProperty" ||
    class_name == "SoftClassProperty" ||
    class_name == "ClassProperty")
{
    uint64_t prop_class = ReadU64(ffield_addr + OFFSET_PROPERTY_CLASS);
    if (IsValidPointer(prop_class)) {
        std::string obj_class_name = GetObjectShortName(prop_class, cfg);
        if (!obj_class_name.empty() && obj_class_name != "None" && obj_class_name != "Invalid") {
            return obj_class_name + "*";
        }
    }

    // Fallback в зависимости от типа
    if (class_name == "ClassProperty" || class_name == "SoftClassProperty")
        return "UClass*";
    return "UObject*";
}
```

---

## Как использовать исправленный код

1. **Замените** ваш текущий код на `UnrealEngineDumper_Fixed.hpp`

2. **Настройте оффсеты** для вашей версии UE. Оффсеты могут отличаться между версиями:
   ```cpp
   // Проверьте эти оффсеты для вашей версии UE!
   constexpr uintptr_t OFFSET_PROPERTY_CLASS = 0x70;
   constexpr uintptr_t OFFSET_ARRAY_INNER = 0x70;
   // и т.д.
   ```

3. **Включите отладочный лог** при первом запуске:
   ```cpp
   DumperConfig cfg;
   cfg.enable_debug_log = true;
   ```

4. **Проверьте вывод** в `DumpLog.txt` на наличие ошибок

---

## Ожидаемый результат

### До (с ошибками):
```cpp
class TextureRenderTarget2D : public TextureRenderTarget {
public:
    /Game/Pioneer/Audio/Dialogue/GenericMale1_Items/Any/Dialogue_GenericMale1_Items_Any_Ping_Item_Ammo_05 SizeX; // 0x1f8 (4)
    read_error_struct1 ClearColor; // 0x200 (16)
    TArray<Unknown> bForceLinearGamma; // 0x212 (1)
};
```

### После (исправленный):
```cpp
class TextureRenderTarget2D : public TextureRenderTarget {
public:
    int32_t SizeX; // Offset: 0x1f8, Size: 0x4
    int32_t SizeY; // Offset: 0x1fc, Size: 0x4
    FLinearColor ClearColor; // Offset: 0x200, Size: 0x10
    uint8_t AddressX; // Offset: 0x210, Size: 0x1
    uint8_t AddressY; // Offset: 0x211, Size: 0x1
    bool bForceLinearGamma : 1; // Offset: 0x212, Size: 0x1
    bool bHDR : 1; // Offset: 0x212, Size: 0x1
    bool bGPUSharedFlag : 1; // Offset: 0x212, Size: 0x1
    uint8_t RenderTargetFormat; // Offset: 0x213, Size: 0x1
    bool bAutoGenerateMips : 1; // Offset: 0x214, Size: 0x1
};
```

---

## Дополнительные рекомендации

1. **Версии Unreal Engine**
   - Оффсеты отличаются между версиями UE (4.25, 4.26, 4.27, 5.0, 5.1, etc.)
   - Используйте ReClass.NET или подобные инструменты для определения правильных оффсетов

2. **FName resolve функция**
   - Убедитесь что ваша `resolve_name` функция правильно работает
   - Она должна обрабатывать как простые имена, так и пути к ассетам

3. **Шифрование указателей**
   - `DecryptClass` и `DecryptOuter` должны правильно расшифровывать указатели
   - В некоторых играх используется XOR шифрование

4. **GUObjectArray структура**
   - Проверьте `num_chunks`, `chunk_len`, `size_uobject_item` для вашей игры
   - Эти значения могут отличаться

5. **Отладка**
   - Всегда включайте `enable_debug_log = true` при первом запуске
   - Проверяйте `DumpLog.txt` на наличие ошибок и предупреждений

---

## Если проблемы остаются

1. **Проверьте FName система**
   - Убедитесь что `resolve_name` корректно работает
   - Попробуйте вывести несколько известных FName для проверки

2. **Проверьте оффсеты**
   - Используйте дизассемблер/отладчик для проверки правильности оффсетов
   - Сравните с известными структурами UE

3. **Добавьте больше логирования**
   - Выводите все прочитанные значения для анализа
   - Логируйте каждый шаг обработки свойств

4. **Тестируйте постепенно**
   - Начните с дампа одного известного класса
   - Постепенно расширяйте охват
